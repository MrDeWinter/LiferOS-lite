import React, { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import { ArrowLeft, BookOpen, ChevronRight, ExternalLink, Globe2, GripVertical, Pencil, Trash2, X } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { useWorldById, type OpenWorld } from '../../lib/worlds/useWorld';
import { useWorlds } from '../../lib/worlds/store';
import { openCardPage, openMap, openStory, openTimeline, openTree, openWorld, openEra } from '../../lib/worlds/nav';
import { propertiesOf, typeAndBelow, type Card } from '../../lib/worlds/model';
import { readerHtml, valueText } from '../../lib/worlds/sites';
import { draftOf } from '../../lib/worlds/writing';
import { buildingOf, storeyLabel } from '../../lib/worlds/buildings';
import { cleanModule, moduleLabel, MODULE_SHOWS, MODULE_SIZES, SHOWS, SIZE_HEIGHT, SIZE_NAMES, type ModuleShow, type ModuleSize, type WorldModule } from '../../lib/worlds/modules';
import { CrmDialog, DialogButtons, FormField } from '../crm/forms';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CardFace, TypeChip } from './WorldIcon';
import { MapStage } from './MapStage';
import { TimelineStage } from './TimelineStage';
import { TreeStage } from './TreeStage';
import { WorldGraph } from './WorldGraph';
import { StoryCover } from './WritingViews';
import './worlds.css';
import './worldModule.css';

/**
 * A world as a module in a page: one of the person's worlds shown live in an ordinary page, as an
 * overview, its cards, one card, a map, a timeline, a relation tree, the world graph or a story. Everything in it can
 * be used where it is: a map goes into the maps and floors it leads to and opens what's inside things, a card opens
 * beside it, a story's chapters read in place. Open in Worlds goes to the world itself.
 */

const NO_BLOCKS = { map: new Set<string>(), timeline: new Set<string>(), tree: new Set<string>() };

/** A card's or chapter's text as readers get it (spoilers kept), cards linked as `data-card`, cleaned once more. */
function textHtml(ow: OpenWorld, html: string, selfId?: string, unlinked?: string[]): string {
  const cards = new Set(ow.cards.map((c) => c.id));
  const out = readerHtml(html, { cards, index: ow.index, selfId, unlinked, blocks: NO_BLOCKS, nameOf: (id) => ow.byId.get(id)?.name });
  return DOMPurify.sanitize(out, { ADD_ATTR: ['data-card', 'data-spoiler'] });
}

/** A click on a card's link in text opens it beside the module. */
const onCardLink = (open: (id: string) => void) => (e: React.MouseEvent) => {
  const a = (e.target as HTMLElement).closest('a[data-card]');
  if (!a) return;
  e.preventDefault();
  open(a.getAttribute('data-card') ?? '');
};

/** `grip`: dragged about inside the text (not in the page's live modules); `onRemove`: its own Remove (the live modules have theirs). */
export const WorldModuleView: React.FC<{ module: WorldModule; editable: boolean; onChange: (m: WorldModule) => void; onRemove?: () => void; grip?: boolean }> = ({ module, editable, onChange, onRemove, grip = true }) => {
  const { me } = usePeople();
  const ow = useWorldById(me.id, module.world, module.era);
  const [peek, setPeek] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  // A map module goes into the maps it leads to in place, with the way back.
  const [trail, setTrail] = useState<string[]>([]);
  useEffect(() => setTrail([]), [module.item, module.show]);
  const height = SIZE_HEIGHT[module.size];

  if (!ow) {
    return (
      <div className="world-module world-module--missing" data-size={module.size}>
        <div className="world-module__head">
          {grip && (
            <span className="world-module__grip" data-drag-handle="" aria-hidden="true">
              <GripVertical size={13} />
            </span>
          )}
          <Globe2 size={14} aria-hidden="true" />
          <strong>{module.label || 'A world from Worlds'}</strong>
          <span className="world-module__spacer" />
          {editable && onRemove && (
            <button type="button" className="icon-btn" aria-label="Take the world out of the page" onClick={onRemove}>
              <Trash2 size={13} />
            </button>
          )}
        </div>
        <p className="world-module__note">This world isn’t shared with you, or it isn’t there any more. Its owner can share it from Pages → Worlds → Share.</p>
      </div>
    );
  }

  const world = ow.world;
  const era = module.era ? (world.eras ?? []).find((e) => e.id === module.era) : undefined;
  const itemName = itemNameOf(ow, module);
  const shownMapId = module.show === 'map' ? trail[trail.length - 1] ?? module.item : undefined;
  const openInWorlds = () => {
    openWorld(world.id);
    if (module.era) openEra(world.id, module.era);
    if (module.show === 'card' && module.item) openCardPage(module.item);
    else if (module.show === 'map' && shownMapId) openMap(shownMapId);
    else if (module.show === 'timeline' && module.item) openTimeline(module.item);
    else if (module.show === 'tree' && module.item) openTree(module.item);
    else if (module.show === 'story' && module.item) openStory(module.item);
  };

  return (
    <div className="world-module" data-show={module.show} data-size={module.size} style={{ ['--world-hue' as string]: String(world.hue) }}>
      <div className="world-module__head">
        {grip && (
          <span className="world-module__grip" data-drag-handle="" title="Drag to move it in the page" aria-hidden="true">
            <GripVertical size={13} />
          </span>
        )}
        <span className="world-module__dot" aria-hidden="true" />
        <strong className="world-module__world">{world.name}</strong>
        <span className="world-module__what">
          {SHOWS[module.show].name}
          {itemName ? `: ${itemName}` : ''}
        </span>
        {era && <span className="world-module__era">In {era.name}</span>}
        <span className="world-module__spacer" />
        {editable && (
          <>
            <button type="button" className="btn-modern-ghost world-module__btn" onClick={() => setChanging(true)}>
              <Pencil size={12} /> Change
            </button>
            {onRemove && (
              <button type="button" className="icon-btn" aria-label="Take the world out of the page" onClick={onRemove}>
                <Trash2 size={13} />
              </button>
            )}
          </>
        )}
        <button type="button" className="btn-modern-ghost world-module__btn" onClick={openInWorlds}>
          <ExternalLink size={12} /> Open in Worlds
        </button>
      </div>
      <div className="world-module__body" data-peek={peek ? '' : undefined}>
        <ModuleBody ow={ow} module={module} height={height} shownMapId={shownMapId} trail={trail} setTrail={setTrail} onCard={setPeek} personId={me.id} />
        {peek && ow.byId.get(peek) && <CardPeek ow={ow} card={ow.byId.get(peek)!} onCard={setPeek} onClose={() => setPeek(null)} />}
      </div>
      {editable && <ModuleDialog open={changing} onOpenChange={setChanging} initial={module} onSave={onChange} />}
    </div>
  );
};

function itemNameOf(ow: OpenWorld, m: WorldModule): string | undefined {
  if (m.show === 'cards' && m.type) return ow.world.types.find((t) => t.id === m.type)?.plural;
  if (!m.item) return undefined;
  switch (SHOWS[m.show].item) {
    case 'card':
      return ow.byId.get(m.item)?.name;
    case 'map':
      return ow.mapsById.get(m.item)?.name;
    case 'timeline':
      return ow.timelinesById.get(m.item)?.name;
    case 'tree':
      return ow.treesById.get(m.item)?.name;
    case 'story':
      return ow.storiesById.get(m.item)?.name;
    default:
      return undefined;
  }
}

const Gone: React.FC<{ what: string }> = ({ what }) => <p className="world-module__note">{what} isn’t in the world any more. Change chooses another.</p>;

const ModuleBody: React.FC<{ ow: OpenWorld; module: WorldModule; height: number; shownMapId?: string; trail: string[]; setTrail: (t: string[]) => void; onCard: (id: string) => void; personId: string }> = ({ ow, module, height, shownMapId, trail, setTrail, onCard, personId }) => {
  switch (module.show) {
    case 'overview':
      return <Overview ow={ow} onCard={onCard} />;
    case 'cards':
      return <Gallery ow={ow} typeId={module.type} onCard={onCard} />;
    case 'card': {
      const card = module.item ? ow.byId.get(module.item) : undefined;
      return card ? <CardWhole ow={ow} card={card} onCard={onCard} /> : <Gone what="That card" />;
    }
    case 'map': {
      const map = shownMapId ? ow.mapsById.get(shownMapId) : undefined;
      if (!map) return <Gone what="That map" />;
      const building = buildingOf(ow.maps, map.id);
      const go = (id: string) => setTrail([...trail, id]);
      // Another floor takes the shown one's place in the way back (back from a floor is to where the building was).
      const toFloor = (id: string) => {
        const base = trail.slice(0, -1);
        setTrail(id === (base[base.length - 1] ?? module.item) ? base : [...base, id]);
      };
      return (
        <div className="world-module__map">
          {(trail.length > 0 || building) && (
            <div className="world-module__mapbar">
              {trail.length > 0 && (
                <button type="button" className="btn-modern-ghost world-module__btn" onClick={() => setTrail(trail.slice(0, -1))}>
                  <ArrowLeft size={12} /> {ow.mapsById.get(trail[trail.length - 2] ?? module.item ?? '')?.name ?? 'Back'}
                </button>
              )}
              {building && (
                <span className="world-module__floors" role="group" aria-label={`${building.name}’s floors`}>
                  {[...building.storeys].reverse().map((s) => (
                    <button key={s.id} type="button" aria-pressed={s.id === map.id} onClick={() => s.id !== map.id && toFloor(s.id)}>
                      {storeyLabel(s, building.name)}
                    </button>
                  ))}
                </span>
              )}
            </div>
          )}
          <div style={{ height }}>
            <MapStage key={map.id} ow={ow} map={map} mode="block" onGo={go} onCard={onCard} />
          </div>
        </div>
      );
    }
    case 'timeline': {
      const tl = module.item ? ow.timelinesById.get(module.item) : undefined;
      return tl ? (
        <div style={{ height }}>
          <TimelineStage ow={ow} timeline={tl} mode="block" onCard={onCard} />
        </div>
      ) : (
        <Gone what="That timeline" />
      );
    }
    case 'tree': {
      const tree = module.item ? ow.treesById.get(module.item) : undefined;
      return tree ? (
        <div style={{ height }}>
          <TreeStage ow={ow} tree={tree} mode="block" onCard={onCard} />
        </div>
      ) : (
        <Gone what="That relation tree" />
      );
    }
    case 'graph':
      return (
        <div className="world-module__graph" style={{ height }}>
          <WorldGraph ow={ow} personId={personId} onCard={onCard} />
        </div>
      );
    case 'story': {
      const story = module.item ? ow.storiesById.get(module.item) : undefined;
      return story ? <StoryModule ow={ow} storyId={story.id} onCard={onCard} /> : <Gone what="That story" />;
    }
  }
};

/** The world at a glance: its line, what it holds, and its cards by type. */
const Overview: React.FC<{ ow: OpenWorld; onCard: (id: string) => void }> = ({ ow, onCard }) => {
  const top = ow.world.types.filter((t) => !t.parentId);
  const counts = [
    [ow.cards.length, 'card', 'cards'],
    [ow.maps.length, 'map', 'maps'],
    [ow.timelines.length, 'timeline', 'timelines'],
    [ow.stories.length, 'story', 'stories'],
  ] as const;
  return (
    <div className="world-module__overview">
      {ow.world.description && <p className="world-module__line">{ow.world.description}</p>}
      <p className="world-module__counts">
        {counts
          .filter(([n]) => n > 0)
          .map(([n, one, many]) => `${n} ${n === 1 ? one : many}`)
          .join(' · ') || 'Nothing in it yet.'}
      </p>
      {top.map((t) => {
        const ids = typeAndBelow(ow.world.types, t.id);
        const cards = ow.cards.filter((c) => ids.has(c.typeId));
        if (!cards.length) return null;
        return (
          <section key={t.id} className="world-module__type">
            <h4>
              <TypeChip type={{ ...t, name: t.plural || t.name }} /> <span>{cards.length}</span>
            </h4>
            <div className="world-module__faces">
              {cards.slice(0, 12).map((c) => (
                <button key={c.id} type="button" className="world-module__face" onClick={() => onCard(c.id)} title={c.name}>
                  <CardFace card={c} type={ow.world.types.find((x) => x.id === c.typeId)} size={30} />
                  <span>{c.name}</span>
                </button>
              ))}
              {cards.length > 12 && <span className="world-module__more">and {cards.length - 12} more</span>}
            </div>
          </section>
        );
      })}
    </div>
  );
};

const firstLine = (ow: OpenWorld, c: Card) => (ow.texts.get(c.id)?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Its cards as a gallery (one type and its subtypes, or all), most recently changed last as in Worlds: by name. */
const Gallery: React.FC<{ ow: OpenWorld; typeId?: string; onCard: (id: string) => void }> = ({ ow, typeId, onCard }) => {
  const [q, setQ] = useState('');
  const ids = typeId ? typeAndBelow(ow.world.types, typeId) : null;
  const all = ow.cards.filter((c) => !ids || ids.has(c.typeId));
  const query = q.trim().toLowerCase();
  const cards = query ? all.filter((c) => c.name.toLowerCase().includes(query) || c.aliases.some((a) => a.toLowerCase().includes(query))) : all;
  const MOST = 48;
  return (
    <div className="world-module__gallery">
      {all.length > 8 && <input className="crm-input world-module__search" placeholder={`Search ${all.length} cards`} aria-label="Search the cards" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="world-module__tiles">
        {cards.slice(0, MOST).map((c) => {
          const type = ow.world.types.find((t) => t.id === c.typeId);
          return (
            <button key={c.id} type="button" className="world-module__tile" onClick={() => onCard(c.id)}>
              <CardFace card={c} type={type} size={56} shape="portrait" />
              <span className="world-module__tiletext">
                <strong>{c.name}</strong>
                <span className="world-module__tiletype">{type?.name}</span>
                {firstLine(ow, c) && <span className="world-module__tileline">{firstLine(ow, c)}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {!cards.length && <p className="world-module__note">{all.length ? 'No card matches.' : 'No cards of this kind yet.'}</p>}
      {cards.length > MOST && <p className="world-module__note">And {cards.length - MOST} more: search, or open the world.</p>}
    </div>
  );
};

/** A card's facts (its type's properties with values), references as cards to open. */
const Facts: React.FC<{ ow: OpenWorld; card: Card; onCard: (id: string) => void }> = ({ ow, card, onCard }) => {
  const rows: { label: string; text?: string; refs?: Card[] }[] = [];
  for (const p of propertiesOf(ow.world.types, card.typeId)) {
    const v = card.values[p.id];
    if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
    if (p.kind === 'reference') {
      const refs = (Array.isArray(v) ? v : [String(v)]).map((id) => ow.byId.get(String(id))).filter((c): c is Card => !!c);
      if (refs.length) rows.push({ label: p.name, refs });
    } else rows.push({ label: p.name, text: valueText(v) });
  }
  if (!rows.length) return null;
  return (
    <dl className="world-module__facts">
      {rows.map((r) => (
        <React.Fragment key={r.label}>
          <dt>{r.label}</dt>
          <dd>
            {r.refs
              ? r.refs.map((c, i) => (
                  <React.Fragment key={c.id}>
                    {i > 0 && ', '}
                    <button type="button" className="world-module__ref" onClick={() => onCard(c.id)}>
                      {c.name}
                    </button>
                  </React.Fragment>
                ))
              : r.text}
          </dd>
        </React.Fragment>
      ))}
    </dl>
  );
};

/** One card whole: picture, name, type, facts and its text, its links opening the cards beside it. */
const CardWhole: React.FC<{ ow: OpenWorld; card: Card; onCard: (id: string) => void }> = ({ ow, card, onCard }) => {
  const html = useMemo(() => textHtml(ow, card.html, card.id, card.unlinked), [ow, card]);
  const type = ow.world.types.find((t) => t.id === card.typeId);
  return (
    <article className="world-module__card">
      <header>
        {card.picture ? <img className="world-module__cardpic" src={card.picture} alt="" /> : <CardFace card={card} type={type} size={64} shape="portrait" />}
        <div>
          <h3>{card.name}</h3>
          <TypeChip type={type} />
          {card.aliases.length > 0 && <p className="world-module__aka">Also {card.aliases.join(', ')}</p>}
        </div>
      </header>
      <Facts ow={ow} card={card} onCard={onCard} />
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div className="world-module__text world-reader" onClick={onCardLink(onCard)} dangerouslySetInnerHTML={{ __html: html }} />
    </article>
  );
};

/** A card opened from the module, over its side: enough to read, and Open in Worlds for the rest. */
const CardPeek: React.FC<{ ow: OpenWorld; card: Card; onCard: (id: string) => void; onClose: () => void }> = ({ ow, card, onCard, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <aside className="world-module__peek menu-surface" aria-label={card.name}>
      <div className="world-module__peekhead">
        <button
          type="button"
          className="btn-modern-ghost world-module__btn"
          onClick={() => {
            openWorld(ow.world.id);
            openCardPage(card.id);
          }}
        >
          <BookOpen size={12} /> Open in Worlds
        </button>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <CardWhole ow={ow} card={card} onCard={onCard} />
    </aside>
  );
};

/** A story: its cover and blurb, and its chapters, each read in place (the version readers get). */
const StoryModule: React.FC<{ ow: OpenWorld; storyId: string; onCard: (id: string) => void }> = ({ ow, storyId, onCard }) => {
  const story = ow.storiesById.get(storyId)!;
  const chapters = ow.chaptersOf(storyId);
  const [reading, setReading] = useState<string | null>(null);
  const ch = reading ? chapters.find((c) => c.id === reading) : undefined;
  const html = useMemo(() => (ch ? textHtml(ow, draftOf(ch, ch.readerDraftId).html, ch.id) : ''), [ow, ch]);
  if (ch) {
    const at = chapters.indexOf(ch);
    return (
      <div className="world-module__story">
        <div className="world-module__mapbar">
          <button type="button" className="btn-modern-ghost world-module__btn" onClick={() => setReading(null)}>
            <ArrowLeft size={12} /> {story.name}
          </button>
          <span className="world-module__spacer" />
          {at + 1 < chapters.length && (
            <button type="button" className="btn-modern-ghost world-module__btn" onClick={() => setReading(chapters[at + 1]!.id)}>
              Next chapter <ChevronRight size={12} />
            </button>
          )}
        </div>
        <h3 className="world-module__chaptertitle">{ch.title || `Chapter ${at + 1}`}</h3>
        {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
        <div className="world-module__text world-reader" onClick={onCardLink(onCard)} dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    );
  }
  return (
    <div className="world-module__story world-module__storyhome">
      <StoryCover story={story} hue={ow.world.hue} size={96} />
      <div>
        <h3>{story.name}</h3>
        {story.blurb && <p className="world-module__line">{story.blurb}</p>}
        <ol className="world-module__chapters">
          {chapters.map((c, i) => (
            <li key={c.id}>
              <button type="button" onClick={() => setReading(c.id)}>
                <span>{c.title || `Chapter ${i + 1}`}</span>
                <span className="world-module__words">{draftOf(c, c.readerDraftId).words.toLocaleString()} words</span>
              </button>
            </li>
          ))}
        </ol>
        {!chapters.length && <p className="world-module__note">No chapters yet.</p>}
      </div>
    </div>
  );
};

// ---- Choosing ---------------------------------------------------------------------------------------------------------

/**
 * Putting a world in a page or changing how it's shown: the world, the way, what it shows (a card, map, timeline,
 * tree or story; a type for the gallery), the size and the era.
 */
export const ModuleDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; initial?: WorldModule | null; onSave: (m: WorldModule) => void }> = ({ open, onOpenChange, initial, onSave }) => {
  const { me } = usePeople();
  const worlds = useWorlds((s) => s.worlds);
  const [worldId, setWorldId] = useState<string>('');
  const [show, setShow] = useState<ModuleShow>('overview');
  const [item, setItem] = useState('');
  const [type, setType] = useState('');
  const [size, setSize] = useState<ModuleSize>('medium');
  const [era, setEra] = useState('');
  useEffect(() => {
    if (!open) return;
    setWorldId(initial?.world ?? worlds[0]?.id ?? '');
    setShow(initial?.show ?? 'overview');
    setItem(initial?.item ?? '');
    setType(initial?.type ?? '');
    setSize(initial?.size ?? 'medium');
    setEra(initial?.era ?? '');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const ow = useWorldById(me.id, worldId, era || null);
  const needs = SHOWS[show].item;
  const choices = useMemo(() => {
    if (!ow || !needs) return [];
    const list = needs === 'card' ? ow.cards : needs === 'map' ? ow.maps : needs === 'timeline' ? ow.timelines : needs === 'tree' ? ow.trees : ow.stories;
    return list.map((x) => ({ id: x.id, name: x.name }));
  }, [ow, needs]);
  // The first one is chosen when the way changes and nothing that fits is.
  useEffect(() => {
    if (needs && !choices.some((c) => c.id === item)) setItem(choices[0]?.id ?? '');
  }, [needs, choices]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready = !!ow && (!needs || choices.some((c) => c.id === item));
  const save = () => {
    if (!ow || !ready) return;
    const m = cleanModule({ world: ow.world.id, show, item: needs ? item : undefined, type: show === 'cards' ? type || undefined : undefined, size, era: era || undefined, label: '' });
    if (!m) return;
    const names = { world: ow.world.name, item: needs ? choices.find((c) => c.id === item)?.name : undefined, type: show === 'cards' && type ? ow.world.types.find((t) => t.id === type)?.plural : undefined };
    onSave({ ...m, label: moduleLabel(m, names) });
    onOpenChange(false);
  };
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={initial ? 'How this world is shown' : 'Put a world in the page'}
      description="It stays live: whatever changes in the world shows here at once, in every window."
      width={540}
      onSubmit={save}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel={initial ? 'Save' : 'Put it in'} disabled={!ready} />}
    >
      {!worlds.length ? (
        <p className="world-module__note">You have no worlds yet. Make one in Pages → Worlds.</p>
      ) : (
        <>
          <FormField label="World" wide>
            <select className="crm-input crm-select" aria-label="The world" value={worldId} onChange={(e) => { setWorldId(e.target.value); setEra(''); setType(''); }}>
              {worlds.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Shown as" wide hint={SHOWS[show].says}>
            <select className="crm-input crm-select" aria-label="Shown as" value={show} onChange={(e) => setShow(e.target.value as ModuleShow)}>
              {MODULE_SHOWS.map((s) => (
                <option key={s} value={s}>
                  {SHOWS[s].name}
                </option>
              ))}
            </select>
          </FormField>
          {needs && (
            <FormField label={needs === 'card' ? 'Card' : needs === 'map' ? 'Map' : needs === 'timeline' ? 'Timeline' : needs === 'tree' ? 'Relation tree' : 'Story'} wide>
              {choices.length ? (
                <select className="crm-input crm-select" aria-label={`Which ${needs}`} value={item} onChange={(e) => setItem(e.target.value)}>
                  {choices.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="world-module__note">This world has none yet.</span>
              )}
            </FormField>
          )}
          {show === 'cards' && ow && (
            <FormField label="Which cards" wide>
              <select className="crm-input crm-select" aria-label="Which cards" value={type} onChange={(e) => setType(e.target.value)}>
                <option value="">All of them</option>
                {ow.world.types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.parentId ? '  ' : ''}
                    {t.plural}
                  </option>
                ))}
              </select>
            </FormField>
          )}
          {(show === 'map' || show === 'timeline' || show === 'tree' || show === 'graph') && (
            <FormField label="Size" wide>
              <SegmentedControl ariaLabel="Size" size="small" value={size} onChange={setSize} options={MODULE_SIZES.map((s) => ({ value: s, label: SIZE_NAMES[s] }))} />
            </FormField>
          )}
          {ow && (ow.world.eras ?? []).length > 0 && (
            <FormField label="Seen" wide hint="Its cards as they are in that era.">
              <select className="crm-input crm-select" aria-label="Seen in" value={era} onChange={(e) => setEra(e.target.value)}>
                <option value="">As it always is</option>
                {(ow.world.eras ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    In {e.name}
                  </option>
                ))}
              </select>
            </FormField>
          )}
        </>
      )}
    </CrmDialog>
  );
};
