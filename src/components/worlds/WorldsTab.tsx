import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, BookOpen, Check, ChevronDown, Clock, Download, FileArchive, Frame, Globe2, Palette, Upload, Map as MapIcon, Network, Plus, Search, Settings2, Users, X } from 'lucide-react';
import '../crm/crm.css';
import './worlds.css';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { usePeople } from '../../lib/people';
import { newId, typeOf } from '../../lib/worlds/model';
import { closeBeside, openBeside, openCanvas, openMap, openStory, openTimeline, openTree, openView, openWorld, setWorldsNav, useWorldsNav, type WorldView } from '../../lib/worlds/nav';
import { htmlToText } from '../../lib/worlds/names';
import { draftOf } from '../../lib/worlds/writing';
import { clearWorldsProblem, saveCard, useWorlds } from '../../lib/worlds/store';
import { useOpenWorld } from '../../lib/worlds/useWorld';
import { CardBeside } from './CardBeside';
import { CardPage } from './CardPage';
import { CardsView } from './CardsView';
import { MapOrPaint } from './PaintStage';
import { MapsView } from './MapsView';
import { TimelinesView, TreesView } from './HistoryViews';
import { TimelineStage } from './TimelineStage';
import { TreeStage } from './TreeStage';
import { StoryStage } from './StoryStage';
import { BookStage } from './BookStage';
import { CanvasStage } from './CanvasStage';
import { CanvasesView } from './CanvasesView';
import { SiteEditor, SitesView, siteIn } from './SitesView';
import { EraBanner, EraMenu, ErasDialog, LookDialog, useWorldLook } from './WorldLook';
import { LanguagesView, LanguageStage } from './LanguagesView';
import { ExportWorldDialog, ImportNotesDialog, ImportWorldZip } from './WorldTransfer';
import { StoriesView } from './WritingViews';
import { NewCardDialog, NewWorldDialog, WorldSettingsDialog } from './WorldDialogs';
import { CardFace } from './WorldIcon';
import { CrmDialog, DialogButtons } from '../crm/forms';
import { WorldHome } from './WorldHome';

const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Pages → Worlds: a world in one frame the CRM's way. The header holds the world
 * switcher, where you are, search, who's in it, Share and New card; then the world's views as record-page tabs; then
 * the stage, and beside it whatever was opened from it. The world's cards are in LiferOS's sidebar too
 * (WorldSidebarTree).
 */
export const WorldsTab: React.FC = () => {
  const { me, people } = usePeople();
  const nav = useWorldsNav();
  const status = useWorlds((s) => s.status);
  const worlds = useWorlds((s) => s.worlds);
  const problem = useWorlds((s) => s.problem);
  const onlineMissing = useWorlds((s) => s.onlineMissing);
  const online = useWorlds((s) => s.online);
  const ow = useOpenWorld(me.id);
  const [newWorld, setNewWorld] = useState(false);
  const [newCard, setNewCard] = useState<{ name?: string; typeId?: string } | null>(null);
  const [settings, setSettings] = useState<null | 'general' | 'people'>(null);
  const [query, setQuery] = useState('');
  const [extras, setExtras] = useState<null | 'eras' | 'look' | 'zip' | 'notes' | 'zip-in'>(null);
  // The sidebar's New card.
  useEffect(() => {
    if (nav.ask !== 'new-card') return;
    setWorldsNav({ ask: null });
    setNewCard({});
  }, [nav.ask]);

  const results = useMemo(() => {
    const q = norm(query.trim());
    if (!q || !ow) return [];
    return ow.cards
      .map((c) => {
        const inName = norm(c.name).includes(q);
        const alias = c.aliases.find((a) => norm(a).includes(q));
        const text = ow.texts.get(c.id)?.text ?? '';
        const at = inName || alias ? -1 : norm(text).indexOf(q);
        return { c, rank: inName ? 3 : alias ? 2 : at >= 0 ? 1 : 0, hit: inName ? typeOf(ow.world, c.typeId)?.name ?? '' : alias ? `Also called “${alias}”` : at >= 0 ? `…${text.slice(Math.max(0, at - 30), at + 50).replace(/\s+/g, ' ')}…` : '' };
      })
      .filter((r) => r.rank > 0)
      .sort((a, b) => b.rank - a.rank || a.c.name.localeCompare(b.c.name))
      .slice(0, 8);
  }, [query, ow]);
  const mapResults = useMemo(() => {
    const q = norm(query.trim());
    if (!q || !ow) return [];
    return ow.maps.filter((m) => norm(m.name).includes(q) || m.labels.some((l) => norm(l.text).includes(q)) || m.regions.some((g) => g.label && norm(g.label.text).includes(q))).slice(0, 4);
  }, [query, ow]);
  const historyResults = useMemo(() => {
    const q = norm(query.trim());
    if (!q || !ow) return [];
    return [
      ...ow.timelines.filter((t) => norm(t.name).includes(q) || t.events.some((e) => e.name && norm(e.name).includes(q)) || t.ages.some((a) => norm(a.name).includes(q))).map((t) => ({ id: t.id, name: t.name, kind: 'timeline' as const })),
      ...ow.trees.filter((t) => norm(t.name).includes(q)).map((t) => ({ id: t.id, name: t.name, kind: 'tree' as const })),
      ...ow.canvases.filter((c) => norm(c.name).includes(q) || c.objects.some((o) => (o.kind === 'frame' && norm(o.title).includes(q)) || ((o.kind === 'note' || o.kind === 'shape') && norm(o.text).includes(q)) || (o.kind === 'text' && norm(htmlToText(o.html)).includes(q)))).map((c) => ({ id: c.id, name: c.name, kind: 'canvas' as const })),
      ...ow.stories.filter((s) => norm(s.name).includes(q)).map((s) => ({ id: s.id, name: s.name, kind: 'story' as const })),
      ...[...ow.chaptersById.values()]
        .filter((c) => norm(c.title).includes(q) || norm(htmlToText(draftOf(c).html)).includes(q))
        .slice(0, 4)
        .map((c) => ({ id: c.id, name: c.title, kind: 'chapter' as const, storyId: c.storyId })),
    ].slice(0, 6);
  }, [query, ow]);

  const look = useWorldLook(ow);
  if (status !== 'ready') return <div className="hud-panel world-message">Opening your worlds…</div>;

  if (!worlds.length || !ow) {
    return (
      <div className="hud-panel world-message world-message--welcome">
        <Globe2 size={28} aria-hidden="true" />
        <h2 className="t-title2">Build a world</h2>
        <p className="t-callout muted">Its people, places, groups, things and events, each a card. Names link by themselves wherever you write them.</p>
        <button type="button" className="btn-modern-primary" onClick={() => setNewWorld(true)}>
          <Plus size={14} /> New world
        </button>
        <ImportWorldZip />
        {onlineMissing && <p className="t-footnote">Worlds stay in this browser until the online setup is run again (Settings → Online setup).</p>}
        <NewWorldDialog open={newWorld} onOpenChange={setNewWorld} />
      </div>
    );
  }

  const { world } = ow;
  const card = nav.view === 'card' && nav.cardId ? ow.byId.get(nav.cardId) : undefined;
  const map = nav.view === 'map' && nav.mapId ? ow.mapsById.get(nav.mapId) : undefined;
  const timeline = nav.view === 'timeline' && nav.timelineId ? ow.timelinesById.get(nav.timelineId) : undefined;
  const tree = nav.view === 'tree' && nav.treeId ? ow.treesById.get(nav.treeId) : undefined;
  const story = (nav.view === 'story' || nav.view === 'book') && nav.storyId ? ow.storiesById.get(nav.storyId) : undefined;
  const canvas = nav.view === 'canvas' && nav.canvasId ? ow.canvasesById.get(nav.canvasId) : undefined;
  const site = nav.view === 'site' ? siteIn(ow, nav.siteId) : undefined;
  const language = nav.view === 'language' && nav.languageId ? ow.languages.find((l) => l.id === nav.languageId) : undefined;
  const view: WorldView = nav.view === 'card' && !card ? 'cards' : nav.view === 'map' && !map ? 'maps' : nav.view === 'timeline' && !timeline ? 'timelines' : nav.view === 'tree' && !tree ? 'trees' : (nav.view === 'story' || nav.view === 'book') && !story ? 'stories' : nav.view === 'canvas' && !canvas ? 'canvases' : nav.view === 'site' && !site ? 'sites' : nav.view === 'language' && !language ? 'languages' : nav.view;
  const side = nav.side[nav.side.length - 1];
  const members = [world.ownerId, ...world.members.map((m) => m.personId)];
  const viewTitle = view === 'home' ? 'Home' : view === 'cards' ? 'Cards' : view === 'maps' ? 'Maps' : view === 'map' ? map?.name ?? '' : view === 'timelines' ? 'Timelines' : view === 'timeline' ? timeline?.name ?? '' : view === 'trees' ? 'Relations' : view === 'tree' ? tree?.name ?? '' : view === 'stories' ? 'Writing' : view === 'story' ? story?.name ?? '' : view === 'book' ? `${story?.name ?? ''} as a book` : view === 'canvases' ? 'Canvas' : view === 'canvas' ? canvas?.name ?? '' : view === 'sites' ? 'Publish' : view === 'site' ? site?.name ?? '' : view === 'languages' ? 'Languages' : view === 'language' ? language?.name ?? '' : card?.name ?? '';
  const makeCard = (name: string, typeId: string) => {
    const id = newId('card');
    const type = typeOf(world, typeId);
    void saveCard({ id, worldId: world.id, name, typeId, html: type?.template ?? '', aliases: [], values: {} }).then(() => openBeside(id));
  };

  return (
    <section className={`world-frame hud-panel ${look.className}`} style={look.style} aria-label={world.name}>
      <header className="crm-page-header world-header">
        <DropdownMenu>
          <DropdownMenuTrigger render={<button type="button" className="crm-sidebar__space world-switcher" aria-label="Switch world" />}>
            <span className="world-tile-icon" style={{ ['--world-hue' as string]: String(world.hue) }} aria-hidden="true" />
            <span className="crm-sidebar__space-text">
              <span className="crm-sidebar__space-name">{world.name}</span>
              <span className="crm-sidebar__space-privacy">
                <Users size={11} />
                <span>{world.members.length ? `Shared with ${world.members.length} ${world.members.length === 1 ? 'person' : 'people'}` : world.ownerId === me.id ? 'Only you' : 'Shared with you'}</span>
              </span>
            </span>
            <ChevronDown size={14} className="crm-sidebar__space-chevron" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="world-switcher__menu">
            <DropdownMenuGroup>
            {worlds.some((w) => w.ownerId === me.id) && <DropdownMenuLabel>Your worlds</DropdownMenuLabel>}
            {worlds
              .filter((w) => w.ownerId === me.id)
              .map((w) => (
                <DropdownMenuItem key={w.id} onClick={() => openWorld(w.id)}>
                  <span className="world-tile-icon world-tile-icon--sm" style={{ ['--world-hue' as string]: String(w.hue) }} aria-hidden="true" />
                  <span style={{ flex: 1 }}>{w.name}</span>
                  {w.id === world.id && <Check size={13} />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuGroup>
            {worlds.some((w) => w.ownerId !== me.id) && <DropdownMenuLabel>Shared with you</DropdownMenuLabel>}
            {worlds
              .filter((w) => w.ownerId !== me.id)
              .map((w) => (
                <DropdownMenuItem key={w.id} onClick={() => openWorld(w.id)}>
                  <span className="world-tile-icon world-tile-icon--sm" style={{ ['--world-hue' as string]: String(w.hue) }} aria-hidden="true" />
                  <span style={{ flex: 1 }}>{w.name}</span>
                  {w.id === world.id && <Check size={13} />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setNewWorld(true)}>
              <Plus size={13} /> New world…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setSettings('general')}>
              <Settings2 size={13} /> World settings: types, people, archive
            </DropdownMenuItem>
            {ow.canEdit && (
              <DropdownMenuItem onClick={() => setExtras('look')}>
                <Palette size={13} /> The world’s look…
              </DropdownMenuItem>
            )}
            {ow.canEdit && (
              <DropdownMenuItem onClick={() => setExtras('eras')}>
                <Clock size={13} /> Eras…
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            {ow.canEdit && (
              <DropdownMenuItem onClick={() => setExtras('notes')}>
                <Upload size={13} /> Bring in notes (Obsidian, Notion, Markdown)…
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setExtras('zip')}>
              <Download size={13} /> Download the world as a zip…
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setExtras('zip-in')}>
              <FileArchive size={13} /> A world from a LiferOS zip…
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <EraMenu ow={ow} onEras={() => setExtras('eras')} />
        <span className="crm-breadcrumbs__sep" aria-hidden="true">›</span>
        <span className="crm-breadcrumbs__current">{viewTitle}</span>
        <span style={{ flex: 1 }} />
        <div className="world-search">
          <label className="search-field world-search__field">
            <Search size={13} aria-hidden="true" />
            <input type="search" aria-label="Search this world" placeholder="Search this world" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
              if (e.key === 'Escape') setQuery('');
              if (e.key === 'Enter' && results[0]) {
                openBeside(results[0].c.id);
                setQuery('');
              }
            }} />
            {query && (
              <button type="button" className="world-search__clear" aria-label="Clear the search" onClick={() => setQuery('')}>
                <X size={12} />
              </button>
            )}
          </label>
          {query.trim() && (
            <div className="menu-surface world-search__results" role="listbox" aria-label="Found in this world">
              {results.map(({ c, hit }) => (
                <button key={c.id} type="button" role="option" aria-selected="false" className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { openBeside(c.id); setQuery(''); }}>
                  <CardFace card={c} type={typeOf(world, c.typeId)} size={24} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600 }}>{c.name}</span>
                    <span className="menu-item__sub world-search__hit">{hit}</span>
                  </span>
                </button>
              ))}
              {mapResults.map((m) => (
                <button key={m.id} type="button" role="option" aria-selected="false" className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { openMap(m.id); setQuery(''); }}>
                  <MapIcon size={16} />
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600 }}>{m.name}</span>
                    <span className="menu-item__sub world-search__hit">A map</span>
                  </span>
                </button>
              ))}
              {historyResults.map((h) => (
                <button key={h.id} type="button" role="option" aria-selected="false" className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { if (h.kind === 'timeline') openTimeline(h.id); else if (h.kind === 'tree') openTree(h.id); else if (h.kind === 'canvas') openCanvas(h.id); else if (h.kind === 'story') openStory(h.id); else openStory((h as { storyId: string }).storyId, h.id); setQuery(''); }}>
                  {h.kind === 'timeline' ? <Clock size={16} /> : h.kind === 'tree' ? <Network size={16} /> : h.kind === 'canvas' ? <Frame size={16} /> : <BookOpen size={16} />}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontWeight: 600 }}>{h.name}</span>
                    <span className="menu-item__sub world-search__hit">{h.kind === 'timeline' ? 'A timeline' : h.kind === 'tree' ? 'A relation tree' : h.kind === 'canvas' ? 'A canvas' : h.kind === 'story' ? 'A story' : `A chapter of ${ow.storiesById.get((h as { storyId: string }).storyId)?.name ?? 'a story'}`}</span>
                  </span>
                </button>
              ))}
              {!results.length && !mapResults.length && !historyResults.length && <div className="menu-label">Nothing in this world matches yet.</div>}
              {ow.canEdit && (
                <>
                  <div className="menu-separator" />
                  <button type="button" className="menu-item" onMouseDown={(e) => e.preventDefault()} onClick={() => { setNewCard({ name: query.trim() }); setQuery(''); }}>
                    <Plus size={13} /> Make a card called “{query.trim()}”
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        {online && (
          <span className="world-people-stack" aria-label={`${members.length} ${members.length === 1 ? 'person' : 'people'} in this world`}>
            {members.slice(0, 4).map((id) => (
              <span key={id} className="person-avatar" data-person={id} title={people.find((p) => p.id === id)?.name}>
                {people.find((p) => p.id === id)?.avatar ?? '?'}
              </span>
            ))}
          </span>
        )}
        <button type="button" className="btn-modern-secondary" onClick={() => setSettings('people')}>
          <Users size={13} /> Share
        </button>
        {ow.canShare && (
          <button type="button" className="btn-modern-secondary" aria-pressed={view === 'sites' || view === 'site'} onClick={() => openView('sites')} title="Publish the world for readers outside LiferOS">
            <Globe2 size={13} /> Publish
          </button>
        )}
        {ow.canEdit && (
          <button type="button" className="btn-modern-primary crm-create" onClick={() => setNewCard({})}>
            <Plus size={14} /> New card
          </button>
        )}
      </header>

      <nav className="crm-tabs" aria-label="This world">
        {(['home', 'stories', 'cards', 'maps', 'timelines', 'trees', 'canvases', 'languages'] as const).map((v) => {
          const selected = view === v || `${v}` === `${view}s` || (v === 'trees' && view === 'tree') || (v === 'canvases' && view === 'canvas') || (v === 'languages' && view === 'language') || (v === 'stories' && (view === 'story' || view === 'book'));
          const count = v === 'cards' ? ow.cards.length : v === 'maps' ? ow.maps.length : v === 'timelines' ? ow.timelines.length : v === 'trees' ? ow.trees.length : v === 'stories' ? ow.stories.length : v === 'canvases' ? ow.canvases.length : v === 'languages' ? ow.languages.length : 0;
          return (
            <button key={v} type="button" className="crm-tabs__tab" aria-selected={selected} aria-current={selected ? 'page' : undefined} onClick={() => (v === 'stories' && nav.storyId && ow.storiesById.has(nav.storyId) && view !== 'story' && view !== 'stories' ? openStory(nav.storyId) : openView(v))}>
              {v === 'home' ? 'Home' : v === 'stories' ? 'Writing' : v === 'cards' ? 'Cards' : v === 'maps' ? 'Maps' : v === 'timelines' ? 'Timelines' : v === 'canvases' ? 'Canvas' : v === 'languages' ? 'Languages' : 'Relations'}
              {(v === 'cards' || count > 0) && v !== 'home' && <span className="crm-tabs__count">{count}</span>}
            </button>
          );
        })}
      </nav>

      <EraBanner ow={ow} />
      {(problem || onlineMissing || !ow.canEdit) && (
        <div className="world-banner">
          <AlertCircle size={14} aria-hidden="true" />
          <span>
            {problem ?? (onlineMissing ? 'Worlds are kept in this browser until the online setup is run again (Settings → Online setup → Copy the setup). They go online then.' : 'This world is shared with you to view.')}
          </span>
          {problem && (
            <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} aria-label="Dismiss" onClick={clearWorldsProblem}>
              <X size={12} />
            </button>
          )}
        </div>
      )}

      <div className="world-body">
        <main className={`world-stage${view === 'map' || view === 'timeline' || view === 'tree' || view === 'story' || view === 'book' || view === 'canvas' || view === 'site' ? ' world-stage--map' : ''}`} key={`${world.id}-${view}-${card?.id ?? ''}-${map?.id ?? ''}-${timeline?.id ?? ''}-${tree?.id ?? ''}-${story?.id ?? ''}-${canvas?.id ?? ''}-${site?.id ?? ''}-${language?.id ?? ''}`}>
          {view === 'home' && <WorldHome ow={ow} onNewCard={(typeId) => setNewCard({ typeId })} />}
          {view === 'cards' && <CardsView ow={ow} onNewCard={(typeId) => setNewCard({ typeId })} />}
          {view === 'card' && card && <CardPage ow={ow} card={card} />}
          {view === 'maps' && <MapsView ow={ow} />}
          {view === 'map' && map && <MapOrPaint key={map.id} ow={ow} map={map} />}
          {view === 'timelines' && <TimelinesView ow={ow} />}
          {view === 'timeline' && timeline && <TimelineStage ow={ow} timeline={timeline} />}
          {view === 'trees' && <TreesView ow={ow} />}
          {view === 'stories' && <StoriesView ow={ow} />}
          {view === 'story' && story && <StoryStage ow={ow} story={story} />}
          {view === 'book' && story && <BookStage ow={ow} story={story} />}
          {view === 'tree' && tree && <TreeStage ow={ow} tree={tree} />}
          {view === 'canvases' && <CanvasesView ow={ow} />}
          {view === 'canvas' && canvas && <CanvasStage ow={ow} canvas={canvas} />}
          {view === 'sites' && <SitesView ow={ow} />}
          {view === 'site' && site && <SiteEditor ow={ow} site={site} />}
          {view === 'languages' && <LanguagesView ow={ow} />}
          {view === 'language' && language && <LanguageStage ow={ow} language={language} />}
        </main>
        {side && (
          <aside className="world-side" aria-label="Beside your work">
            <CardBeside ow={ow} id={side} canBack={nav.side.length > 1} onMake={(name, typeId) => { closeBeside(); makeCard(name, typeId); }} />
          </aside>
        )}
      </div>

      <NewWorldDialog open={newWorld} onOpenChange={setNewWorld} />
      <ErasDialog open={extras === 'eras'} onOpenChange={(o) => !o && setExtras(null)} ow={ow} personId={me.id} />
      <LookDialog open={extras === 'look'} onOpenChange={(o) => !o && setExtras(null)} ow={ow} personId={me.id} />
      <ExportWorldDialog open={extras === 'zip'} onOpenChange={(o) => !o && setExtras(null)} ow={ow} />
      <ImportNotesDialog open={extras === 'notes'} onOpenChange={(o) => !o && setExtras(null)} ow={ow} />
      <CrmDialog open={extras === 'zip-in'} onOpenChange={(o) => !o && setExtras(null)} title="A world from a LiferOS zip" description="A world downloaded from LiferOS (its zip with world.json) comes back as a new world of yours, with everything in it. The world you’re in stays as it is." width={460} footer={<DialogButtons onCancel={() => setExtras(null)} submitLabel="Close" />} onSubmit={() => setExtras(null)}>
        <ImportWorldZip onDone={() => setExtras(null)} />
      </CrmDialog>
      <NewCardDialog open={newCard !== null} onOpenChange={(o) => !o && setNewCard(null)} ow={ow} initialName={newCard?.name} initialType={newCard?.typeId} />
      <WorldSettingsDialog open={settings !== null} onOpenChange={(o) => !o && setSettings(null)} ow={ow} personId={me.id} tab={settings ?? 'general'} />
    </section>
  );
};

