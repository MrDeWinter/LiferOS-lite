import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  MessageSquare,
  ArrowDownToLine,
  ArrowUpToLine,
  Brush,
  Castle,
  Orbit,
  Sparkles,
  Waypoints,
  ChevronDown,
  ChevronUp,
  Compass,
  Crown,
  Flag,
  Home,
  Download,
  Eye,
  EyeOff,
  Hand,
  ImagePlus,
  Layers,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Maximize,
  Minimize,
  Minus,
  MousePointer2,
  MoreHorizontal,
  Pencil,
  Pentagon,
  Plus,
  Redo2,
  Route,
  Ruler,
  Spline,
  Stamp,
  Trash2,
  Type,
  Undo2,
  Unlink,
  Wand2,
  X,
} from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { SegmentedControl } from '../ui/SegmentedControl';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { confirmAction } from '../../lib/confirm';
import { mapPicture } from '../../lib/images';
import { gsap, prefersReducedMotion } from '../../lib/motion';
import * as M from '../../lib/worlds/maps';
import * as N from '../../lib/worlds/nations';
import { newId, propertiesOf, typeOf, TYPE_COLOR_VAR, TYPE_COLORS, TYPE_ICONS, type TravelSpeed, type World } from '../../lib/worlds/model';
import { openBeside, openCardPage, openMap, openMapUp, setWorldsNav, useWorldsNav } from '../../lib/worlds/nav';
import { changeMap, deleteMap, mapById, putWorldFile, removeWorldFile, saveCard, saveMap, saveWorld, worldFileUrl } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { exportMapPicture } from '../../lib/worlds/mapExport';
import { ASSET_GROUPS, assetById, assetSuits, MAP_ASSETS, setOfGenre } from '../../lib/worlds/mapAssets';
import { decorationMarkup, decorationNameMarkup, foundLegendItems, furnitureMarkup, gridMarkup, labelPathD, legendItems, letterSpacing as spacingOf, STYLE_FILTER, styleMarkup } from '../../lib/worlds/mapOverlay';
import { LiveHere, LivePointers, SpotComments, useLivePointers } from './SpotComments';
import { AssetPanel, assetTile, CartographyPanel, copiesOf, DEFAULT_STAMP, DecorationInspector, PrintDialog, type StampSettings } from './MapDecor';
import { CardFace, TypeGlyph } from './WorldIcon';
import { changeJourney, journeyState, JourneyMarks, JourneyPanel, JourneyPaths, journeysShown, legsOn, onJourneyChange, PlaybackBar, restoreJourney, setJourneyState, stopFromClick, useJourneyState } from './MapJourneys';
import { addStop, type Journey } from '../../lib/worlds/journeys';
import { usePeople } from '../../lib/people';
import * as C from '../../lib/worlds/city';
import { newCityMap } from '../../lib/worlds/citySave';
import { cityNext } from './CityStage';
import * as S from '../../lib/worlds/space';
import * as R from '../../lib/worlds/routes';
import { newSpaceMap, saveSky } from '../../lib/worlds/spaceSave';
import { newPaintedMap } from '../../lib/worlds/paintSave';
import * as F from '../../lib/worlds/floor';
import { addStorey, newBuilding } from '../../lib/worlds/floorSave';
import { floorNext } from './FloorStage';
import { paintNext } from './PaintStage';
import { TerritoryOverlay, TerritoryPanel, useTerritory } from './MapTerritory';
import { InsideDialog, InsideFields, LinkField, openLink } from './MapInside';

/** The Leads into choice that makes a new city map for a pin. */
const NEW_CITY = '__new-city';
/** And the choices that make a star system map for a star, or a painted map for a planet. */
const NEW_SYSTEM = '__new-system';
const NEW_PLANET = '__new-planet';
const NEW_BUILDING = '__new-building';
/** The kind of building, and who lives there, a pin's or a placed asset's look suggests. */
function buildingFor(asset: string | undefined, genre: string | undefined): Partial<F.FloorChoices> {
  const a = asset ?? '';
  const theme = F.floorThemeOfGenre(genre);
  const has = (...ids: string[]) => ids.some((id) => a === id || a.includes(id));
  const kind: F.BuildingKind = has('castle', 'keep', 'fort', 'palace', 'motte', 'barbican', 'gatehouse', 'ice-palace', 'cloud-castle', 'dark-tower') ? 'keep'
    : has('manor', 'country-house', 'hunting-lodge', 'embassy', 'casino') ? 'manor'
    : has('inn', 'tavern', 'cafe', 'jazz', 'dance-hall', 'grand-hotel') ? 'inn'
    : has('temple', 'church', 'cathedral', 'abbey', 'chapel', 'mosque', 'pagoda', 'monastery', 'shrine', 'moon-temple') ? 'temple'
    : has('shop', 'market', 'department-store', 'smithy', 'mill') ? 'shop'
    : has('barracks', 'military', 'headquarters', 'bunker', 'pillbox', 'camp', 'command-centre') ? 'barracks'
    : has('hospital') ? 'hospital'
    : has('apartments', 'arcology', 'skyscraper', 'hab-module', 'dome') ? 'apartment'
    : has('office', 'guildhall', 'university', 'mage-academy', 'research') ? 'office'
    : has('starship', 'cruiser', 'station', 'shuttle', 'dropship', 'sky-ship') ? 'starship'
    : has('farm', 'longhouse', 'tithe-barn') ? 'farmhouse'
    : has('hamlet', 'village', 'cottage', 'witch-hut', 'hermitage', 'fishing') ? 'cottage' : 'townhouse';
  const cls: F.SocialClass = has('palace', 'castle', 'grand-hotel', 'embassy', 'cathedral', 'cloud-castle', 'ice-palace') ? 'grand' : has('manor', 'country-house', 'casino', 'keep') ? 'wealthy' : has('hamlet', 'cottage', 'hut', 'hermitage', 'fishing', 'camp') ? 'poor' : 'common';
  const fits = F.BUILDING_KINDS.find((b) => b.id === kind)!.themes.includes(theme as never);
  return { theme: kind === 'starship' ? 'scifi' : theme, kind: fits || kind === 'starship' ? kind : 'townhouse', class: cls, upper: cls === 'poor' ? 0 : 1, cellar: cls === 'grand' || kind === 'keep' || kind === 'inn', furnish: true };
}

/**
 * A world's map: the author's picture, panned and zoomed (the wheel zooms
 * towards the pointer, up to 15×), with pins, regions that share borders, labels and layers on it, and the tools in a
 * glass bar at the bottom (V, P, R, T, M; Space or H to pan). Click a pin and its card opens beside; a pin or region
 * can lead into another map, with the way back at the top. `mode="block"` is the same map inside a card's text: no
 * tools, zoom and reset on hover, live as the map changes.
 */

type Tool = 'select' | 'pin' | 'region' | 'label' | 'measure' | 'pan' | 'stamp' | 'journey' | 'lane' | 'territory' | 'comment';
type Sel = { kind: 'pin' | 'region' | 'label' | 'decoration' | 'lane'; id: string } | { kind: 'corner'; regionId: string; pointId: string } | null;
type Hit = { kind: 'pin' | 'region' | 'label' | 'region-label' | 'corner' | 'decoration' | 'lane' | 'carto'; id: string; regionId?: string } | null;
type Drag =
  | { kind: 'pin' | 'label' | 'region' | 'region-label' | 'decoration'; id: string; dx: number; dy: number }
  // The map maker's furniture: `from` is its middle when the drag began.
  | { kind: 'carto'; id: M.CartoPiece; dx: number; dy: number; from: M.XY }
  // A body of a star system going round its orbit: `body` is its id in the sky, `angle` where it's been taken.
  | { kind: 'body'; body: string; angle: number }
  | { kind: 'corner'; regionId: string; pointId: string; detach: boolean; at: M.XY };

type HistoryStep = { map: M.WorldMap } | { journeyId: string; journey: Journey | null };

const DRAG_ID = 'pt-dragging';
const STAMP_KEY = 'liferos.worlds.stamp.v1';
/** Decorations copied with Ctrl+C, for Ctrl+V on this map or another. */
let decoClipboard: M.MapDecoration[] = [];
const r2 = (n: number) => Math.round(n * 100) / 100;
const CLUSTER_PX = 26;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isTyping = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const FONT_FAMILY: Record<M.LabelFont, string> = {
  serif: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif",
  sans: "'Avenir Next', 'Segoe UI', system-ui, sans-serif",
  hand: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive",
  mono: "'SF Mono', Consolas, monospace",
};
export const labelFont = (f: M.LabelFont) => FONT_FAMILY[f];

/** A map's picture as an address for this page (null while it can't be had: asked again every 20 s). */
export function useMapPicture(map: Pick<M.WorldMap, 'worldId' | 'picture'>): string | null | undefined {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    void worldFileUrl(map.worldId, map.picture.fileId).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [map.worldId, map.picture.fileId, turn]);
  useEffect(() => {
    if (url !== null) return;
    const t = window.setTimeout(() => setTurn((n) => n + 1), 20_000);
    return () => window.clearTimeout(t);
  }, [url]);
  return url;
}

/** What a pin, region or label shows and stands for. */
function useNames(ow: OpenWorld) {
  return useMemo(
    () => ({
      card: (id: string) => ow.byId.get(id)?.name,
      map: (id: string) => ow.mapsById.get(id)?.name,
    }),
    [ow],
  );
}

/** A star system with one body taken to `angle` degrees round its orbit. */
const withBodyAngle = (system: S.StarSystem, body: string, angle: number): S.StarSystem => ({ ...system, bodies: system.bodies.map((b) => (b.id === body ? { ...b, angle } : b)) });

/** A map with a piece of its furniture dragged so its middle is at `to` (in the picture's pixels), kept on it. */
function withCartoAt(map: M.WorldMap, id: M.CartoPiece, to: M.XY): M.WorldMap {
  const c = map.carto;
  const part = c?.[id];
  if (!c || !part) return map;
  const at = { x: Math.min(1, Math.max(0, to.x / map.picture.width)), y: Math.min(1, Math.max(0, to.y / map.picture.height)) };
  return { ...map, carto: { ...c, [id]: { ...part, at } } };
}

const ringPath = (ring: M.XY[]) => (ring.length ? `M${ring.map((p) => `${p.x} ${p.y}`).join('L')}Z` : '');

/**
 * `onGo` and `onCard`: where a block sends a click that leads into another map or onto a card. A world
 * module in a page keeps both in place; without them a block opens them in Worlds.
 */
export const MapStage: React.FC<{ ow: OpenWorld; map: M.WorldMap; mode?: 'stage' | 'block'; onPaint?: () => void; onCity?: () => void; onSky?: () => void; onFloor?: () => void; onGo?: (mapId: string) => void; onCard?: (cardId: string) => void }> = ({ ow, map, mode = 'stage', onPaint, onCity, onSky, onFloor, onGo, onCard }) => {
  // Routes: the one being drawn, the kind it's drawn as, a bend being moved, the world's own kinds.
  const [routeDraft, setRouteDraft] = useState<{ from: string; via: R.RoutePoint[] } | null>(null);
  const ownKinds = ow.world.routeKinds ?? [];
  const [routeKind, setRouteKind] = useState<string>(() => (map.sky ? 'hyperlane' : (R.routeKindsFor(ow.world.genre, ow.world.routeKinds ?? [])[0]?.kinds[0]?.id ?? 'road')));
  const [bend, setBend] = useState<{ routeId: string; index: number; at?: M.XY } | null>(null);
  const bendDrag = useRef<{ routeId: string; index: number; at?: M.XY } | null>(null);
  const [kindsOpen, setKindsOpen] = useState(false);
  const [endDrag, setEndDrag] = useState<{ routeId: string; at: M.XY } | null>(null);
  const nav = useWorldsNav();
  const block = mode === 'block';
  const editable = ow.canEdit && !block;
  const url = useMapPicture(map);
  const names = useNames(ow);
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<M.View | null>(null);
  const viewRef = useRef<M.View | null>(null);
  viewRef.current = view;
  const [tool, setTool] = useState<Tool>(() => (!block && journeyState().toolOpen ? 'journey' : 'select'));
  const [sel, setSel] = useState<Sel>(null);
  const [layerId, setLayerId] = useState(map.layers[0]?.id ?? 'layer-1');
  const terr = useTerritory(map, tool === 'territory', layerId);
  const [reading, setReading] = useState<string | null>(null);
  const [inspectorHeld, setInspectorHeld] = useState(false);
  const cartoFrom = useRef<M.XY | null>(null);
  // Comments pinned to spots: one being written, and whether resolved ones show.
  const [commentDraft, setCommentDraft] = useState<M.XY | null>(null);
  const [showResolved, setShowResolved] = useState(false);
  // The others' pointers on this map while the world is shared.
  const pointers = useLivePointers(ow, `map:${map.id}`, !block);
  const wrapGroupId = useMemo(() => `world-wrap-${Math.random().toString(36).slice(2, 9)}`, []);
  const heldTimer = useRef(0);
  const [drag, setDragState] = useState<Drag | null>(null);
  // The drag as it is this instant: a pointer let go before the last move was drawn still lands where it was let go.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (d: Drag | null) => {
    dragRef.current = d;
    setDragState(d);
  };
  const [hover, setHover] = useState<M.XY | null>(null);
  const [panHold, setPanHold] = useState(false);
  const [drawing, setDrawing] = useState<M.RingStep[] | null>(null);
  const [route, setRoute] = useState<{ points: M.XY[]; done: boolean } | null>(null);
  const [ask, setAsk] = useState<{ screen: M.XY; at: M.XY } | null>(null);
  const [problem, setProblem] = useState('');
  const [focus, setFocus] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [dialog, setDialog] = useState<null | 'rename' | 'scale'>(null);
  const [hoverClusterKey, setHoverCluster] = useState<string | null>(null);
  // Stage 10: decorations chosen, the stamp, the map maker's panel, saving at print size, a scatter being drawn, a
  // box being dragged to choose, and a label's path being drawn.
  const [picked, setPicked] = useState<string[]>([]);
  const [stamp, setStampState] = useState<StampSettings>(() => {
    try {
      return { ...DEFAULT_STAMP, ...(JSON.parse(localStorage.getItem(STAMP_KEY) ?? '{}') as Partial<StampSettings>) };
    } catch {
      return DEFAULT_STAMP;
    }
  });
  const setStamp = (s: StampSettings) => {
    setStampState(s);
    try {
      localStorage.setItem(STAMP_KEY, JSON.stringify(s));
    } catch {
      // not kept
    }
  };
  const [cartoOpen, setCartoOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [scatter, setScatter] = useState<M.MapDecoration[] | null>(null);
  const scatterRef = useRef<{ last: M.XY | null; list: M.MapDecoration[] } | null>(null);
  const [box, setBoxState] = useState<{ a: M.XY; b: M.XY } | null>(null);
  const boxNow = useRef<{ a: M.XY; b: M.XY } | null>(null);
  const setBox = (b: { a: M.XY; b: M.XY } | null) => {
    boxNow.current = b;
    setBoxState(b);
  };
  const [pathFor, setPathFor] = useState<{ labelId: string; points: M.XY[] } | null>(null);
  // The map's changes and, since Stage 22, its journeys' (a step is a map as it was, or a journey as it was, null when it wasn't there).
  const history = useRef<{ past: HistoryStep[]; future: HistoryStep[] }>({ past: [], future: [] });
  const pictureInput = useRef<HTMLInputElement>(null);
  const down = useRef<{ x: number; y: number; hit: Hit; moved: boolean; shift: boolean; pan: boolean; tx: number; ty: number; startPic: M.XY; mode?: 'stamp' | 'box' | 'territory' } | null>(null);
  // Stage 11: the journey being set out or played (kept outside the stage, so it goes on from map to map).
  const journeys = useJourneyState();

  // Asked to open with the Journeys tool (a card's page, a timeline).
  useEffect(() => {
    if (!journeys.openTool || block) return;
    setJourneyState({ openTool: false, toolOpen: true });
    setTool('journey');
  }, [journeys.openTool, block]);

  // Stay on a layer that's there.
  useEffect(() => {
    if (!map.layers.some((l) => l.id === layerId)) setLayerId(map.layers[0]?.id ?? 'layer-1');
  }, [map.layers, layerId]);

  // ---- The view ----

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fitAll = useCallback((): M.View => M.fitBox({ x: 0, y: 0, w: map.picture.width, h: map.picture.height }, size.w, size.h, block ? 8 : 24), [map.picture.width, map.picture.height, size.w, size.h, block]);
  const minScale = fitAll().scale * 0.5;

  const fitStart = useCallback((): M.View => {
    const focusId = nav.mapFocus;
    if (focusId && !block) {
      const pin = map.pins.find((p) => p.id === focusId);
      const region = map.regions.find((g) => g.id === focusId);
      const deco = (map.decorations ?? []).find((d) => d.id === focusId);
      const at = pin ?? deco ?? (region ? M.ringCentre(M.ringOf(map, region)) : null);
      if (at) {
        const fit = fitAll();
        const scale = Math.min(M.MAX_ZOOM, fit.scale * 2.5);
        return { scale, tx: size.w / 2 - at.x * scale, ty: size.h / 2 - at.y * scale };
      }
    }
    // A floor plan opens on the whole storey (its labels and furniture fill it anyway).
    const box = map.floor ? null : M.contentBox(map);
    return box && !block ? M.fitBox(box, size.w, size.h, 60, fitAll().scale * 6) : fitAll();
  }, [map, nav.mapFocus, size.w, size.h, block, fitAll]);

  // A map opens fitted to what's on it (or the whole picture); opening another starts again.
  const placedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!size.w || !size.h) return;
    if (placedFor.current === map.id && view) return;
    placedFor.current = map.id;
    setView(fitStart());
    setSel(null);
    setDrawing(null);
    setRoute(null);
    setAsk(null);
    history.current = { past: [], future: [] };
  }, [map.id, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  // Asked to show a pin or region (a card's "On maps"): go to it and choose it.
  useEffect(() => {
    const focusId = nav.mapFocus;
    if (!focusId || !size.w || !size.h || block) return;
    setView(fitStart());
    setSel(map.pins.some((p) => p.id === focusId) ? { kind: 'pin', id: focusId } : map.regions.some((g) => g.id === focusId) ? { kind: 'region', id: focusId } : (map.decorations ?? []).some((d) => d.id === focusId) ? { kind: 'decoration', id: focusId } : null);
    setWorldsNav({ mapFocus: null });
  }, [nav.mapFocus, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const zoomBy = (factor: number, sx = size.w / 2, sy = size.h / 2) => setView((v) => (v ? M.zoomAround(v, factor, sx, sy, minScale) : v));

  // The wheel zooms towards the pointer (in a card's text only with Ctrl, so the page still scrolls).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (block && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016));
      setView((v) => (v ? M.zoomAround(v, factor, e.clientX - r.left, e.clientY - r.top, minScale) : v));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [block, minScale]);

  // ---- Changes ----

  const commit = useCallback(
    (change: (m: M.WorldMap) => M.WorldMap) => {
      const before = mapById(map.id);
      if (!before) return;
      let after: M.WorldMap;
      try {
        after = change(before);
      } catch (e) {
        setProblem(errorText(e));
        return;
      }
      if (after === before) return;
      setProblem('');
      history.current = { past: [...history.current.past.slice(-49), { map: before }], future: [] };
      saveMap(after).catch((e) => setProblem(errorText(e)));
    },
    [map.id],
  );
  // A journey changed on this map (a stop put down, moved or taken out, one made or deleted) is a step of its own.
  useEffect(
    () =>
      onJourneyChange((id, before, after) => {
        if (![before, after].some((j) => j?.stops.some((s) => s.mapId === map.id))) return;
        history.current = { past: [...history.current.past.slice(-49), { journeyId: id, journey: before }], future: [] };
        setHistoryTurn((n) => n + 1);
      }),
    [map.id],
  );
  const [, setHistoryTurn] = useState(0);
  /** Puts a step back, and gives what's there now for the other way. */
  const putBack = (step: HistoryStep): HistoryStep | null => {
    if ('map' in step) {
      const now = mapById(map.id);
      if (!now) return null;
      saveMap(step.map).catch((e) => setProblem(errorText(e)));
      return { map: now };
    }
    const now = ow.journeysById.get(step.journeyId) ?? null;
    restoreJourney(step.journeyId, step.journey).catch((e) => setProblem(errorText(e)));
    return { journeyId: step.journeyId, journey: now };
  };
  const undo = () => {
    const h = history.current;
    const prev = h.past.pop();
    if (!prev) return;
    const now = putBack(prev);
    if (now) h.future.push(now);
    setSel(null);
    setHistoryTurn((n) => n + 1);
  };
  const redo = () => {
    const h = history.current;
    const next = h.future.pop();
    if (!next) return;
    const now = putBack(next);
    if (now) h.past.push(now);
    setSel(null);
    setHistoryTurn((n) => n + 1);
  };

  // ---- What's shown: the map with what's being dragged moved ----

  const shown = useMemo(() => {
    if (!drag) return map;
    if (drag.kind === 'corner') {
      if (drag.detach) {
        const d = M.detachPoint(map, drag.regionId, drag.pointId, drag.at, DRAG_ID);
        return d.map;
      }
      return M.movePoint(map, drag.pointId, drag.at);
    }
    if (drag.kind === 'carto') return withCartoAt(map, drag.id, { x: drag.from.x + drag.dx, y: drag.from.y + drag.dy });
    if (drag.kind === 'body') return map.sky?.system ? { ...map, pins: S.syncBodyPins(map, withBodyAngle(map.sky.system, drag.body, drag.angle)) } : map;
    if (drag.kind === 'region-label') return { ...map, regions: map.regions.map((g) => (g.id === drag.id && g.label ? { ...g, label: { ...g.label, dx: g.label.dx + drag.dx, dy: g.label.dy + drag.dy } } : g)) };
    if (drag.kind === 'decoration') return M.moveBy(map, { decorations: picked.includes(drag.id) ? picked : [drag.id] }, drag.dx, drag.dy);
    return M.moveBy(map, { [`${drag.kind}s`]: [drag.id] }, drag.dx, drag.dy);
  }, [map, drag, picked]);

  const visible = M.visibleLayers(shown);
  const rank = M.layerRank(shown);
  const points = useMemo(() => M.pointMap(shown), [shown]);
  // As drawn: the political look's colours on nations and provinces.
  const regions = useMemo(() => N.regionsAsDrawn(shown), [shown]).filter((g) => visible.has(g.layerId)).sort((a, b) => (rank.get(a.layerId) ?? 0) - (rank.get(b.layerId) ?? 0));
  const political = !!shown.carto?.political;
  const labels = shown.labels.filter((l) => visible.has(l.layerId)).sort((a, b) => (rank.get(a.layerId) ?? 0) - (rank.get(b.layerId) ?? 0));
  const pins = shown.pins.filter((p) => visible.has(p.layerId));
  /** Pins on shown layers by id, for drawing lanes between them. */
  const shownPins = new Map(pins.map((p) => [p.id, p]));
  const v = view ?? fitAll();
  const fit = fitAll();
  const small = v.scale < fit.scale * 0.8;

  // On a planet pins show again a picture's width east and west (as `<id>@<offset>`), where they're on screen.
  const wrapW = R.wrapWidth(map);
  const pinSpots = (wrapW ? [0, -wrapW, wrapW] : [0]).flatMap((ox) =>
    pins
      .map((p) => ({ id: ox ? `${p.id}@${ox}` : p.id, ...M.toScreen(v, { x: p.x + ox, y: p.y }) }))
      .filter((s) => !ox || (s.x > -40 && s.x < size.w + 40)),
  );
  // Pins close together on screen gather into one marker.
  const clusters = M.clusterPins(pinSpots, CLUSTER_PX);
  const hoverCluster = hoverClusterKey ? clusters.find((c) => c.ids.join('+') === hoverClusterKey) : undefined;

  const toPic = (e: { clientX: number; clientY: number }): M.XY => {
    const r = boxRef.current!.getBoundingClientRect();
    return M.toPicture(v, { x: e.clientX - r.left, y: e.clientY - r.top });
  };
  const local = (e: { clientX: number; clientY: number }): M.XY => {
    const r = boxRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const snapR = 10 / v.scale;

  const selectedRegion = sel?.kind === 'region' ? shown.regions.find((g) => g.id === sel.id) : sel?.kind === 'corner' ? shown.regions.find((g) => g.id === sel.regionId) : undefined;

  // ---- Drawing a region ----

  const stepXY = (s: M.RingStep): M.XY | undefined => ('pointId' in s ? points.get(s.pointId) : s.at);
  const finishDrawing = (steps = drawing) => {
    if (!steps) return;
    const clean = steps.filter((s, i) => {
      const p = stepXY(s);
      const q = i ? stepXY(steps[i - 1]!) : undefined;
      return p && (!q || M.distance(p, q) > 2 / v.scale);
    });
    setDrawing(null);
    if (clean.length < 3) {
      if (clean.length) setProblem('A region needs at least three corners.');
      return;
    }
    const id = M.mapId('region');
    commit((m) => M.addRegion(m, { id, layerId, steps: clean }).map);
    setSel({ kind: 'region', id });
  };
  const addStep = (at: M.XY) => {
    const snap = M.snapTarget(map, layerId, at, snapR);
    const steps = drawing ?? [];
    const first = steps[0] ? stepXY(steps[0]) : undefined;
    if (steps.length >= 3 && first && M.distance(first, snap?.at ?? at) <= snapR) return finishDrawing(steps);
    const step: M.RingStep = snap?.kind === 'point' ? { pointId: snap.pointId } : snap?.kind === 'edge' ? { edge: { a: snap.a, b: snap.b }, at: snap.at } : { at };
    setDrawing([...steps, step]);
  };

  // ---- Into a map ----

  const enterMap = (target: string, at?: M.XY) => {
    if (!ow.mapsById.has(target)) return setProblem('That map isn’t in this world any more.');
    if (!at || prefersReducedMotion() || block) return onGo ? onGo(target) : openMap(target, { from: map.id });
    const from = { ...v };
    const scale = Math.min(M.MAX_ZOOM, v.scale * 3);
    const goal = { scale, tx: size.w / 2 - at.x * scale, ty: size.h / 2 - at.y * scale };
    const tween = { t: 0 };
    gsap.to(tween, {
      t: 1,
      duration: 0.32,
      ease: 'power2.in',
      onUpdate: () => setView({ scale: from.scale + (goal.scale - from.scale) * tween.t, tx: from.tx + (goal.tx - from.tx) * tween.t, ty: from.ty + (goal.ty - from.ty) * tween.t }),
      onComplete: () => openMap(target, { from: map.id }),
    });
  };

  // ---- Pointer ----

  const hitOf = (el: Element | null): Hit => {
    const h = el?.closest<HTMLElement | SVGElement>('[data-hit]');
    if (!h) return null;
    const kind = h.dataset.hit as NonNullable<Hit>['kind'];
    return { kind, id: h.dataset.id ?? '', regionId: h.dataset.region };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    if (!view) return;
    const hit = hitOf(e.target as Element);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    // Painting a nation: every drag is a stroke.
    if (tool === 'territory' && editable && e.button === 0 && !panHold) {
      down.current = { ...local(e), hit, moved: false, shift: e.shiftKey, pan: false, tx: view.tx, ty: view.ty, startPic: toPic(e), mode: 'territory' };
      terr.begin(toPic(e));
      return;
    }
    // Stamping: a click puts one down; with Scatter, dragging puts many.
    if (tool === 'stamp' && editable && e.button === 0 && !panHold) {
      down.current = { ...local(e), hit, moved: false, shift: e.shiftKey, pan: false, tx: view.tx, ty: view.ty, startPic: toPic(e), mode: 'stamp' };
      if (stamp.scatter) {
        const first = makeStamp(toPic(e), true);
        scatterRef.current = { last: local(e), list: [first] };
        setScatter([first]);
      }
      return;
    }
    // Shift-drag on the map: a box that chooses the decorations in it.
    if (tool === 'select' && editable && e.shiftKey && e.button === 0 && (!hit || hit.kind === 'region')) {
      down.current = { ...local(e), hit, moved: false, shift: true, pan: false, tx: view.tx, ty: view.ty, startPic: toPic(e), mode: 'box' };
      setBox({ a: local(e), b: local(e) });
      return;
    }
    // A body of a star system goes round its orbit when it's dragged.
    const onOrbit = hit?.kind === 'pin' && !!map.pins.find((p) => p.id === hit.id)?.body && !map.sky?.system;
    const pan = e.button === 1 || panHold || tool === 'pan' || !editable || tool !== 'select' || !hit || hit.kind === 'region' || hit.kind === 'lane' || onOrbit;
    down.current = { ...local(e), hit, moved: false, shift: e.shiftKey, pan, tx: view.tx, ty: view.ty, startPic: toPic(e) };
    // A piece of the map maker's furniture: where its middle is now, from what's drawn.
    if (hit?.kind === 'carto') {
      const el = (e.target as Element).closest('[data-hit="carto"]') as SVGGraphicsElement | null;
      const b = el?.getBBox();
      cartoFrom.current = b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : toPic(e);
    }
    if (hit?.kind === 'region' && editable && tool === 'select' && sel?.kind === 'region' && sel.id === hit.id) down.current.pan = false;
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = down.current;
    if (!d) {
      if (tool === 'region' || tool === 'measure' || tool === 'territory') setHover(toPic(e));
      return;
    }
    const at = local(e);
    if (d.mode === 'territory') {
      setHover(toPic(e));
      terr.extend(toPic(e));
      return;
    }
    if (d.mode === 'box') {
      d.moved = true;
      setBox({ a: boxNow.current?.a ?? at, b: at });
      return;
    }
    if (d.mode === 'stamp') {
      if (!stamp.scatter) return;
      const sc = scatterRef.current;
      if (!sc) return;
      d.moved = true;
      if (sc.last && Math.hypot(at.x - sc.last.x, at.y - sc.last.y) < stamp.spacing) return;
      const jitter = stamp.spacing * 0.35 * stamp.vary;
      const spot = { x: at.x + (Math.random() - 0.5) * jitter * 2, y: at.y + (Math.random() - 0.5) * jitter * 2 };
      sc.list.push(makeStamp(M.toPicture(v, spot), true));
      sc.last = at;
      setScatter([...sc.list]);
      return;
    }
    if (!d.moved && Math.hypot(at.x - d.x, at.y - d.y) < 4) return;
    d.moved = true;
    if (d.pan) {
      setView((cur) => (cur ? { ...cur, tx: d.tx + (at.x - d.x), ty: d.ty + (at.y - d.y) } : cur));
      return;
    }
    const pic = toPic(e);
    const dx = pic.x - d.startPic.x;
    const dy = pic.y - d.startPic.y;
    const h = d.hit!;
    if (h.kind === 'corner') setDrag({ kind: 'corner', regionId: h.regionId ?? '', pointId: h.id, detach: d.shift, at: pic });
    else if (h.kind === 'carto') setDrag({ kind: 'carto', id: h.id as M.CartoPiece, dx, dy, from: cartoFrom.current ?? d.startPic });
    else if (h.kind === 'pin' && map.sky?.system && map.pins.find((p) => p.id === h.id)?.body) {
      const body = map.pins.find((p) => p.id === h.id)!.body!;
      const around = S.layoutSystem(map.sky.system, map.picture.width, map.picture.height).placed.get(body);
      if (around && around.r > 0) setDrag({ kind: 'body', body, angle: (Math.round((Math.atan2(pic.y - around.cy, pic.x - around.cx) * 180) / Math.PI) + 360) % 360 });
    }
    else if (h.kind !== 'lane') setDrag({ kind: h.kind, id: h.id, dx, dy });
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (d.mode === 'territory') return terr.end();
    if (d.mode === 'box') {
      const b = boxNow.current;
      setBox(null);
      if (!b) return;
      const [x0, x1] = [Math.min(b.a.x, b.b.x), Math.max(b.a.x, b.b.x)];
      const [y0, y1] = [Math.min(b.a.y, b.b.y), Math.max(b.a.y, b.b.y)];
      const inBox = (map.decorations ?? []).filter((dd) => visible.has(dd.layerId)).filter((dd) => {
        const s = M.toScreen(v, dd);
        return s.x >= x0 && s.x <= x1 && s.y >= y0 && s.y <= y1;
      });
      const ids = [...new Set([...(e.ctrlKey || e.metaKey ? picked : []), ...inBox.map((dd) => dd.id)])];
      setPicked(ids);
      setSel(ids.length ? { kind: 'decoration', id: ids[0]! } : null);
      return;
    }
    if (d.mode === 'stamp') {
      if (stamp.scatter) {
        const list = scatterRef.current?.list ?? [];
        scatterRef.current = null;
        setScatter(null);
        if (list.length) commit((m) => ({ ...m, decorations: [...(m.decorations ?? []), ...list].slice(-M.MAP_LIMITS.decorations) }));
        return;
      }
      const one = makeStamp(toPic(e), false);
      commit((m) => ({ ...m, decorations: [...(m.decorations ?? []), one].slice(-M.MAP_LIMITS.decorations) }));
      return;
    }
    if (!d.moved) {
      if (isDouble(e)) return onDoubleClick(d.hit, e);
      return click(d.hit, e);
    }
    // Where it was let go, not only where it was last drawn.
    const last = dragRef.current;
    const pic = toPic(e);
    const dr: Drag | null = !last ? null : last.kind === 'corner' ? { ...last, at: pic } : last.kind === 'body' ? last : { ...last, dx: pic.x - d.startPic.x, dy: pic.y - d.startPic.y };
    setDrag(null);
    if (!dr) return;
    if (dr.kind === 'corner') {
      const pointId = dr.pointId;
      commit((m) => {
        let next = m;
        let id = pointId;
        if (dr.detach) ({ map: next, pointId: id } = M.detachPoint(next, dr.regionId, pointId, dr.at));
        else next = M.movePoint(next, pointId, dr.at);
        // Dropped on another region's corner or edge: the two now share it.
        const own = new Set(next.regions.filter((g) => g.points.includes(id)).flatMap((g) => g.points));
        const region = next.regions.find((g) => g.points.includes(id));
        const snap = region ? M.snapTarget(next, region.layerId, dr.at, snapR, own) : null;
        if (snap?.kind === 'point') return M.mergePoint(next, id, snap.pointId);
        if (snap?.kind === 'edge') return M.joinEdge(next, id, snap.a, snap.b, snap.at);
        return next;
      });
      return;
    }
    if (dr.kind === 'body') {
      // Its new place on its orbit, and the sky drawn again (its moons' orbits go with it).
      const sky = map.sky;
      if (!sky?.system) return;
      history.current = { past: [...history.current.past.slice(-49), { map }], future: [] };
      saveSky(map, { ...sky, system: withBodyAngle(sky.system, dr.body, dr.angle) }).catch((err) => setProblem(errorText(err)));
      return;
    }
    if (dr.kind === 'carto') {
      const to = { x: dr.from.x + dr.dx, y: dr.from.y + dr.dy };
      commit((m) => withCartoAt(m, dr.id, to));
      return;
    }
    if (dr.kind === 'region-label') {
      commit((m) => ({ ...m, regions: m.regions.map((g) => (g.id === dr.id && g.label ? { ...g, label: { ...g.label, dx: g.label.dx + dr.dx, dy: g.label.dy + dr.dy } } : g)) }));
      return;
    }
    if (dr.kind === 'decoration') {
      const ids = picked.includes(dr.id) ? picked : [dr.id];
      commit((m) => M.moveBy(m, { decorations: ids }, dr.dx, dr.dy));
      return;
    }
    commit((m) => M.moveBy(m, { [`${dr.kind}s`]: [dr.id] }, dr.dx, dr.dy));
  };

  /** The route being drawn, kept: it ends at the last pin clicked (bends after it are let go). */
  /** The route being drawn, kept: it ends at the last pin, or, when the last click was in open country, there. */
  const finishRoute = (d: { from: string; via: R.RoutePoint[] }) => {
    const last = d.via[d.via.length - 1];
    if (!last) {
      setProblem('Click where the route goes: a pin, or anywhere for it to end in open country.');
      return;
    }
    const id = M.mapId('route');
    const via = d.via.slice(0, -1);
    const ends = 'pin' in last ? { to: last.pin } : { to: '', end: { x: last.x, y: last.y } };
    commit((m) => ({ ...m, lanes: [...(m.lanes ?? []), { id, from: d.from, ...ends, kind: routeKind, ...(via.length ? { via } : {}) }] }));
    setRouteDraft(null);
    setSel({ kind: 'lane', id });
    setProblem('');
  };

  const click = (hit: Hit, e: React.PointerEvent) => {
    const at = toPic(e);
    // The inspector waits a moment after a click on something a double-click opens (a map it leads into, its card,
    // what's inside, a website), so the double-click reaches it even where the inspector would open over it.
    // Anything else shows its inspector at once.
    const opensOnDouble = (() => {
      if (!hit) return false;
      if (hit.kind === 'pin') {
        const p = map.pins.find((x) => x.id === hit.id);
        return !!(p?.mapId || p?.cardId || p?.url);
      }
      if (hit.kind === 'decoration') {
        const d = (map.decorations ?? []).find((x) => x.id === hit.id);
        return !!(d?.mapId || d?.cardId || d?.url || d?.inside?.length || d?.lock);
      }
      if (hit.kind === 'region') {
        const g = map.regions.find((x) => x.id === hit.id);
        return !!(g?.mapId || g?.cardId || g?.url);
      }
      if (hit.kind === 'label') return !!map.labels.find((x) => x.id === hit.id)?.url;
      return false;
    })();
    // A click on the title, compass, scale bar or legend opens the map maker's panel.
    if (hit?.kind === 'carto') {
      if (editable) setCartoOpen(true);
      return;
    }
    // A comment where it was clicked.
    if (tool === 'comment' && editable && !block) {
      setCommentDraft(at);
      return;
    }
    if (opensOnDouble) {
      setInspectorHeld(true);
      window.clearTimeout(heldTimer.current);
      heldTimer.current = window.setTimeout(() => setInspectorHeld(false), 480);
    }
    if (block) {
      // One click does it in a block: into the map it leads to, what's inside opened, else its card or link.
      const toCard = (id: string) => (onCard ? onCard(id) : openBeside(id));
      if (hit?.kind === 'pin') {
        const pin = map.pins.find((p) => p.id === hit.id);
        if (pin?.mapId) enterMap(pin.mapId);
        else if (pin?.cardId) toCard(pin.cardId);
        else if (pin?.url) openLink(pin.url);
      } else if (hit?.kind === 'region' || hit?.kind === 'region-label') {
        const g = map.regions.find((x) => x.id === hit.id);
        if (g?.mapId) enterMap(g.mapId);
        else if (g?.cardId) toCard(g.cardId);
        else if (g?.url) openLink(g.url);
      } else if (hit?.kind === 'decoration') {
        const d = (map.decorations ?? []).find((x) => x.id === hit.id);
        if (d?.inside?.length) setReading(d.id);
        else if (d?.mapId) enterMap(d.mapId);
        else if (d?.cardId) toCard(d.cardId);
        else if (d?.url) openLink(d.url);
      } else if (hit?.kind === 'label') {
        const l = map.labels.find((x) => x.id === hit.id);
        if (l?.url) openLink(l.url);
      }
      return;
    }
    if (pathFor) {
      setPathFor({ ...pathFor, points: [...pathFor.points, at] });
      return;
    }
    if (tool === 'pan') return;
    if (tool === 'journey') {
      const id = journeys.editing;
      if (!editable || !id || !ow.journeysById.has(id)) return;
      const stop = stopFromClick(map, at, v.scale, hit?.kind === 'pin' ? hit.id : undefined);
      void changeJourney(id, (j) => addStop(j, stop)).then(() => setJourneyState({ stopId: stop.id })).catch((err) => setProblem(errorText(err)));
      return;
    }
    if (tool === 'lane' && editable) {
      // A route: the pin it starts at, then pins it stops at and points it bends through; the last pin again ends it.
      const d = routeDraft;
      if (hit?.kind === 'pin') {
        if (!d) return setRouteDraft({ from: hit.id, via: [] });
        const last = d.via[d.via.length - 1];
        if (last && 'pin' in last && last.pin === hit.id) return finishRoute(d);
        if (!d.via.length && d.from === hit.id) return;
        return setRouteDraft({ ...d, via: [...d.via, { pin: hit.id }] });
      }
      if (!d) return;
      return setRouteDraft({ ...d, via: [...d.via, { x: r2(at.x), y: r2(at.y) }] });
    }
    if (tool === 'region' && editable) return addStep(at);
    if (tool === 'measure') {
      setRoute((r) => (!r || r.done ? { points: [at], done: false } : { ...r, points: [...r.points, at] }));
      return;
    }
    if (tool === 'label' && editable) {
      const id = M.mapId('label');
      commit((m) => ({ ...m, labels: [...m.labels, { id, layerId, x: at.x, y: at.y, text: 'New label', style: { ...(m.lastStyle ?? M.DEFAULT_LABEL), size: Math.round(Math.max(12, 18 / v.scale)) } }] }));
      setSel({ kind: 'label', id });
      setTool('select');
      return;
    }
    if (tool === 'pin' && editable && (!hit || hit.kind !== 'pin')) {
      setAsk({ screen: local(e), at });
      return;
    }
    // Select.
    if (!hit) {
      setPicked([]);
      return setSel(null);
    }
    if (hit.kind === 'decoration') {
      const next = e.shiftKey ? (picked.includes(hit.id) ? picked.filter((x) => x !== hit.id) : [...picked, hit.id]) : [hit.id];
      setPicked(next);
      setSel(next.length ? { kind: 'decoration', id: next[next.length - 1]! } : null);
      return;
    }
    setPicked([]);
    if (hit.kind === 'lane') return setSel({ kind: 'lane', id: hit.id });
    if (hit.kind === 'pin') {
      setSel({ kind: 'pin', id: hit.id });
      const pin = map.pins.find((p) => p.id === hit.id);
      if (pin?.cardId) openBeside(pin.cardId);
    } else if (hit.kind === 'region' || hit.kind === 'region-label') {
      setSel({ kind: 'region', id: hit.id });
      const g = map.regions.find((x) => x.id === hit.id);
      if (g?.cardId) openBeside(g.cardId);
    } else if (hit.kind === 'label') setSel({ kind: 'label', id: hit.id });
    else if (hit.kind === 'corner') setSel({ kind: 'corner', regionId: hit.regionId ?? '', pointId: hit.id });
  };

  // The surface holds the pointer while it's down, so the browser's own double-click doesn't reach what was clicked:
  // two clicks close together in time and place are one here.
  const lastClick = useRef<{ t: number; x: number; y: number } | null>(null);
  const isDouble = (e: React.PointerEvent) => {
    const at = local(e);
    const was = lastClick.current;
    const double = !!was && e.timeStamp - was.t < 450 && Math.hypot(at.x - was.x, at.y - was.y) < 8;
    lastClick.current = double ? null : { t: e.timeStamp, ...at };
    return double;
  };

  const finishPath = () => {
    const lp = pathFor;
    setPathFor(null);
    if (!lp || lp.points.length < 2) return;
    commit((m) => ({ ...m, labels: m.labels.map((l) => (l.id === lp.labelId ? (({ curve: _c, ...rest }) => ({ ...rest, path: lp.points.map((p) => ({ x: r2(p.x), y: r2(p.y) })) }))(l) : l)) }));
  };

  /** A decoration from the stamp, at a place in the picture (varied in size and turn when scattered). */
  const makeStamp = (at: M.XY, varied: boolean): M.MapDecoration => {
    const r = varied ? stamp.vary : 0;
    // An indoor asset on a map with a scale goes down at its real size: a bed is 2 m long on a floor plan.
    const indoor = assetById(stamp.asset)?.indoor;
    const real = indoor && map.scale && !M.isSpaceUnit(map.scale.unit) ? indoor.metres / (map.scale.kmPerPx * 1000) : 0;
    const size = (real && real >= 3 ? real : stamp.size / v.scale) * (1 + (Math.random() - 0.5) * r * 0.8);
    const rotation = Math.round(Math.max(-180, Math.min(180, stamp.rotation + (Math.random() - 0.5) * r * 50)));
    return { id: M.mapId('deco'), layerId, asset: stamp.asset, x: r2(at.x), y: r2(at.y), size: r2(Math.max(4, size)), rotation, ...(varied && r > 0.3 && Math.random() < 0.5 ? { flip: true } : {}), ...(stamp.ink ? { ink: stamp.ink } : {}), ...(stamp.fill ? { fill: stamp.fill } : {}), opacity: 1 };
  };

  const onDoubleClick = (hit: Hit, e: React.PointerEvent) => {
    if (pathFor) return finishPath();
    if (tool === 'lane' && routeDraft) {
      const d = routeDraft;
      const last = d.via[d.via.length - 1];
      const isLast = !!last && 'pin' in last && hit?.kind === 'pin' && last.pin === hit.id;
      return finishRoute(hit?.kind === 'pin' && !isLast && hit.id !== d.from ? { ...d, via: [...d.via, { pin: hit.id }] } : d);
    }
    if (hit?.kind === 'lane' && editable && sel?.kind === 'lane' && sel.id === hit.id) {
      // A bend added where the chosen route was double-clicked.
      const route = (map.lanes ?? []).find((l) => l.id === hit.id);
      if (!route) return;
      const at = toPic(e);
      const stops = R.routeStops(route, R.pinsById(map.pins)).map((s) => s.at);
      let best = 0;
      let bestD = Infinity;
      for (let i = 1; i < stops.length; i += 1) {
        const dd = M.projectOnSegment(at, stops[i - 1]!, stops[i]!).d;
        if (dd < bestD) {
          bestD = dd;
          best = i - 1;
        }
      }
      const via = [...(route.via ?? [])];
      via.splice(best, 0, { x: r2(at.x), y: r2(at.y) });
      commit((m) => ({ ...m, lanes: (m.lanes ?? []).map((l) => (l.id === route.id ? { ...l, via } : l)) }));
      setBend({ routeId: route.id, index: best });
      return;
    }
    if (tool === 'region' && drawing) return finishDrawing();
    if (tool === 'measure' && route) return setRoute({ ...route, done: true });
    if (hit?.kind === 'pin') {
      const pin = map.pins.find((p) => p.id === hit.id);
      if (pin?.mapId) return enterMap(pin.mapId, pin);
      if (pin?.cardId && !block) return openCardPage(pin.cardId);
      if (pin?.url) return openLink(pin.url);
    }
    if (hit?.kind === 'decoration') {
      const d = (map.decorations ?? []).find((x) => x.id === hit.id);
      if (d?.mapId) return enterMap(d.mapId, d);
      if (d?.inside?.length) return setReading(d.id);
      if (d?.cardId && !block) return openCardPage(d.cardId);
      if (d?.url) return openLink(d.url);
    }
    if (hit?.kind === 'label') {
      const l = map.labels.find((x) => x.id === hit.id);
      if (l?.url) return openLink(l.url);
    }
    if (hit?.kind === 'region' || hit?.kind === 'region-label') {
      const g = map.regions.find((x) => x.id === hit.id);
      // A selected region double-clicked on its edge gets a corner there.
      if (editable && g && sel?.kind === 'region' && sel.id === g.id) {
        const at = toPic(e);
        const snap = M.snapTarget(map, g.layerId, at, snapR * 1.5);
        if (snap?.kind === 'edge' && g.points.includes(snap.a) && g.points.includes(snap.b)) {
          const id = M.mapId('pt');
          commit((m) => M.insertOnEdge(m, snap.a, snap.b, snap.at, id).map);
          setSel({ kind: 'corner', regionId: g.id, pointId: id });
          return;
        }
      }
      if (g?.mapId) return enterMap(g.mapId, M.ringCentre(M.ringOf(map, g)));
      if (g?.url && !g.cardId) return openLink(g.url);
    }
  };

  // Cards and maps dragged from the sidebar become pins.
  const onDrop = (e: React.DragEvent) => {
    if (!editable) return;
    const cardId = e.dataTransfer.getData('application/x-liferos-world-card');
    const mapIdDropped = e.dataTransfer.getData('application/x-liferos-world-map');
    if (!cardId && !mapIdDropped) return;
    e.preventDefault();
    const at = toPic(e);
    const id = M.mapId('pin');
    if (cardId) {
      if (!ow.byId.has(cardId)) return;
      commit((m) => ({ ...m, pins: [...m.pins, { id, layerId, x: at.x, y: at.y, cardId, size: 'm' }] }));
    } else {
      if (mapIdDropped === map.id || !ow.mapsById.has(mapIdDropped)) return;
      commit((m) => ({ ...m, pins: [...m.pins, { id, layerId, x: at.x, y: at.y, mapId: mapIdDropped, icon: 'globe', size: 'm' }] }));
    }
    setSel({ kind: 'pin', id });
    dropAnimation.current = id;
  };
  const dropAnimation = useRef<string | null>(null);

  // ---- Keys (on the stage only) ----

  const routeKeys = useRef({ draft: routeDraft, finish: () => {}, cancel: () => {}, back: () => {} });
  routeKeys.current = {
    draft: routeDraft,
    finish: () => routeDraft && finishRoute(routeDraft),
    cancel: () => setRouteDraft(null),
    back: () => setRouteDraft((d) => (!d ? d : d.via.length ? { ...d, via: d.via.slice(0, -1) } : null)),
  };
  const keyState = useRef({ tool, sel, drawing, route, ask, picked, pathFor });
  keyState.current = { tool, sel, drawing, route, ask, picked, pathFor };
  useEffect(() => {
    if (block) return;
    const onKey = (e: KeyboardEvent) => {
      // Keys belong to the map unless something is being typed or a dialog is open over it.
      if (!boxRef.current?.isConnected || isTyping(e.target) || document.querySelector('[role="dialog"][aria-modal="true"], .crm-dialog, .confirm-dialog')) return;
      const k = e.key;
      const { sel: s, drawing: dr, route: rt, ask: a } = keyState.current;
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
        if (!editable) return;
        e.preventDefault();
        return e.shiftKey ? redo() : undo();
      }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') {
        if (!editable) return;
        e.preventDefault();
        return redo();
      }
      // Decorations: copy, paste, duplicate.
      if ((e.ctrlKey || e.metaKey) && editable && ['c', 'v', 'd'].includes(k.toLowerCase())) {
        const ids = keyState.current.picked;
        const list = (map.decorations ?? []).filter((dd) => ids.includes(dd.id));
        const lower = k.toLowerCase();
        if (lower === 'c' && list.length) {
          decoClipboard = list;
          e.preventDefault();
          return;
        }
        const from = lower === 'd' ? list : lower === 'v' ? decoClipboard : [];
        if (!from.length) return;
        e.preventDefault();
        const copies = copiesOf(from, (lower === 'd' ? 16 : 24) / v.scale, (lower === 'd' ? 16 : 24) / v.scale).map((c) => (map.layers.some((l) => l.id === c.layerId) ? c : { ...c, layerId }));
        commit((m) => ({ ...m, decorations: [...(m.decorations ?? []), ...copies].slice(-M.MAP_LIMITS.decorations) }));
        setPicked(copies.map((c) => c.id));
        setSel({ kind: 'decoration', id: copies[copies.length - 1]!.id });
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const rk = routeKeys.current;
      if (rk.draft) {
        if (k === 'Enter') return rk.finish();
        if (k === 'Escape') return rk.cancel();
        if (k === 'Backspace' || k === 'Delete') {
          e.preventDefault();
          return rk.back();
        }
      }
      const lp = keyState.current.pathFor;
      if (lp) {
        if (k === 'Enter') return finishPath();
        if (k === 'Escape') return setPathFor(null);
        if (k === 'Backspace' || k === 'Delete') {
          e.preventDefault();
          return setPathFor({ ...lp, points: lp.points.slice(0, -1) });
        }
      }
      if (k === ' ') {
        e.preventDefault();
        setPanHold(true);
        return;
      }
      if (k === 'Escape') {
        if (a) return setAsk(null);
        if (dr) return setDrawing(null);
        if (rt) return setRoute(null);
        if (focus) return setFocus(false);
        setPicked([]);
        return setSel(null);
      }
      if (k === 'Enter') {
        if (dr) return finishDrawing(dr);
        if (rt && !rt.done) return setRoute({ ...rt, done: true });
      }
      if ((k === 'Backspace' || k === 'Delete') && dr) {
        e.preventDefault();
        return setDrawing(dr.length > 1 ? dr.slice(0, -1) : null);
      }
      if ((k === 'Delete' || k === 'Backspace') && s && editable) {
        e.preventDefault();
        return removeSelected(s);
      }
      const tools: Record<string, Tool> = { v: 'select', p: 'pin', r: 'region', z: 'region', t: 'label', m: 'measure', h: 'pan', a: 'stamp', j: 'journey', l: 'lane', c: 'comment', ...(!map.floor ? { b: 'territory' as const } : {}) };
      const next = tools[k.toLowerCase()];
      if (next && (editable || next === 'select' || next === 'measure' || next === 'pan' || next === 'journey')) {
        if (k.toLowerCase() === 'z' && keyState.current.tool === 'region') return chooseTool('select');
        return chooseTool(next);
      }
      if (k === 'f') return setFocus((f) => !f);
      if (k === '0') return setView(fitStart());
      if (k === '+' || k === '=') return zoomBy(1.4);
      if (k === '-') return zoomBy(1 / 1.4);
    };
    const onUp = (e: KeyboardEvent) => e.key === ' ' && setPanHold(false);
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
    };
  });

  // Focus: the map over the whole window, with cards still opening beside it.
  useEffect(() => {
    const frame = boxRef.current?.closest('.world-frame');
    if (!frame) return;
    frame.toggleAttribute('data-map-focus', focus);
    document.documentElement.toggleAttribute('data-worlds-focus', focus);
    return () => {
      frame.removeAttribute('data-map-focus');
      document.documentElement.removeAttribute('data-worlds-focus');
    };
  }, [focus]);

  const chooseTool = (t: Tool) => {
    setTool(t);
    setRouteDraft(null);
    setBend(null);
    setJourneyState({ toolOpen: t === 'journey' });
    setPathFor(null);
    setDrawing(null);
    setAsk(null);
    if (t !== 'measure') setRoute(null);
  };

  const removeSelected = (s: NonNullable<Sel>) => {
    if (s.kind === 'corner') {
      commit((m) => {
        const r = M.removePoint(m, s.pointId);
        if (r.removedRegions.length) setProblem('A region left with fewer than three corners was taken away. Undo brings it back.');
        return r.map;
      });
    } else if (s.kind === 'decoration') {
      const ids = new Set(picked.length ? picked : [s.id]);
      commit((m) => ({ ...m, decorations: (m.decorations ?? []).filter((d) => !ids.has(d.id)) }));
      setPicked([]);
    } else if (s.kind === 'lane') {
      const b = bend;
      if (b && b.routeId === s.id) {
        commit((m) => ({ ...m, lanes: (m.lanes ?? []).map((l) => (l.id === s.id ? { ...l, via: (l.via ?? []).filter((_, i) => i !== b.index) } : l)) }));
        setBend(null);
        return;
      }
      commit((m) => ({ ...m, lanes: (m.lanes ?? []).filter((l) => l.id !== s.id) }));
    }
    else commit((m) => M.removeItem(m, s.kind as 'pin' | 'region' | 'label', s.id));
    setSel(null);
  };

  // The drop of a new pin (once, brief; never while panning or zooming).
  const pinEls = useRef(new Map<string, HTMLElement>());
  useEffect(() => {
    const id = dropAnimation.current;
    if (!id) return;
    dropAnimation.current = null;
    const el = pinEls.current.get(id);
    if (el && !prefersReducedMotion()) gsap.fromTo(el, { y: -14, opacity: 0 }, { y: 0, opacity: 1, duration: 0.28, ease: 'back.out(2)', clearProps: 'transform,opacity' });
  });

  // ---- Drawing ----

  const patternId = (g: M.MapRegion) => `pat-${map.id}-${g.pattern}-${g.fill.slice(1)}`;
  const patterns = [...new Map(regions.filter((g) => g.pattern !== 'solid' && g.pattern !== 'none').map((g) => [patternId(g), g])).values()];
  const pattSize = 10 / v.scale;

  const labelText = (text: string, x: number, y: number, style: M.LabelStyle, props: React.SVGProps<SVGTextElement>) => (
    <text
      x={x}
      y={y}
      textAnchor="middle"
      dominantBaseline="central"
      fontFamily={FONT_FAMILY[style.font]}
      fontSize={style.size}
      fontStyle={style.italic ? 'italic' : undefined}
      fontWeight={style.bold ? 700 : 500}
      letterSpacing={spacingOf(style) || undefined}
      fill={style.color}
      stroke={style.outline}
      strokeWidth={(style.outlineWidth * style.size) / 14}
      strokeLinejoin="round"
      paintOrder="stroke"
      transform={style.rotation ? `rotate(${style.rotation} ${x} ${y})` : undefined}
      {...props}
    >
      {text}
    </text>
  );

  /** A label whose words follow a curve or a path. */
  const curvedLabel = (l: M.MapLabel, d: string, props: React.SVGProps<SVGTextElement>) => {
    const id = `lp-${map.id}-${l.id}`;
    const st = l.style;
    return (
      <g transform={st.rotation && !l.path ? `rotate(${st.rotation} ${l.x} ${l.y})` : undefined}>
        <defs>
          <path id={id} d={d} />
        </defs>
        <text
          fontFamily={FONT_FAMILY[st.font]}
          fontSize={st.size}
          fontStyle={st.italic ? 'italic' : undefined}
          fontWeight={st.bold ? 700 : 500}
          letterSpacing={spacingOf(st) || undefined}
          fill={st.color}
          stroke={st.outline}
          strokeWidth={(st.outlineWidth * st.size) / 14}
          strokeLinejoin="round"
          paintOrder="stroke"
          dominantBaseline="central"
          {...props}
        >
          <textPath href={`#${id}`} startOffset="50%" textAnchor="middle">
            {l.text}
          </textPath>
        </text>
      </g>
    );
  };

  // Stage 10: what's drawn over the picture.
  const carto = shown.carto;
  const styleSvg = useMemo(() => (carto?.style && carto.style !== 'plain' ? styleMarkup(shown, carto.style) : ''), [shown.id, shown.picture, carto?.style]); // eslint-disable-line react-hooks/exhaustive-deps
  const gridSvg = useMemo(() => (carto?.grid ? gridMarkup(shown, carto.grid) : ''), [shown.picture, shown.scale, carto?.grid]); // eslint-disable-line react-hooks/exhaustive-deps
  // Borders and capitals, at screen size.
  const bordersSvg = useMemo(() => N.bordersMarkup(shown, 1 / v.scale, M.visibleLayers(shown)), [shown, v.scale]);
  const regionCardName = (id: string) => {
    const g = shown.regions.find((r) => r.id === id);
    return g?.cardId ? ow.byId.get(g.cardId)?.name : undefined;
  };
  const furnitureSvg = useMemo(() => (carto ? furnitureMarkup(shown, legendItems(shown, regionCardName, ow.world.routeKinds ?? [])) : ''), [shown, carto, ow.byId]); // eslint-disable-line react-hooks/exhaustive-deps
  // What the legend finds by itself, for the map maker's panel to leave in or out.
  const legendFound = useMemo(() => (cartoOpen && carto?.legend ? foundLegendItems(map, regionCardName, ow.world.routeKinds ?? []) : []), [cartoOpen, carto?.legend, map, ow.byId]); // eslint-disable-line react-hooks/exhaustive-deps
  const decoMarkup = useMemo(() => new Map((shown.decorations ?? []).map((d) => [d.id, decorationMarkup(d)])), [shown.decorations, ow.assetsVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  // A placed asset's name under it: its own, else its card's.
  const decoName = (d: M.MapDecoration) => d.name || (d.cardId ? ow.byId.get(d.cardId)?.name ?? '' : '');
  const decos = [...(shown.decorations ?? []).filter((d) => visible.has(d.layerId)).sort((a, b) => (rank.get(a.layerId) ?? 0) - (rank.get(b.layerId) ?? 0)), ...(scatter ?? [])];
  const pickedSet = new Set(picked);

  const drawingPts = (drawing ?? []).map(stepXY).filter((p): p is M.XY => !!p);
  const hoverSnap = (tool === 'region' && hover && editable) ? M.snapTarget(map, layerId, hover, snapR) : null;
  const shared = selectedRegion ? M.sharedCorners(shown, selectedRegion.id) : new Set<string>();

  const pinFor = (p: M.MapPin) => {
    const card = p.cardId ? ow.byId.get(p.cardId) : undefined;
    const type = card ? typeOf(ow.world, card.typeId) : undefined;
    const tone = p.color ? TYPE_COLOR_VAR[p.color] : type ? TYPE_COLOR_VAR[type.color] : 'var(--accent-amber)';
    const name = M.nameOf(p, names.card, names.map) || 'A pin';
    return { card, type, tone, name };
  };

  const selectedPin = sel?.kind === 'pin' ? map.pins.find((p) => p.id === sel.id) : undefined;
  const selectedLabel = sel?.kind === 'label' ? map.labels.find((l) => l.id === sel.id) : undefined;
  const regionOfSel = sel?.kind === 'region' ? map.regions.find((g) => g.id === sel.id) : undefined;

  const up = M.mapsLeadingTo(ow.maps, map.id);
  const journeyLegs = block ? [] : legsOn(ow, journeysShown(ow, map.id, journeys.editing), map.id);
  const trail = nav.mapTrail.map((id) => ow.mapsById.get(id)).filter((m): m is M.WorldMap => !!m);
  const trailShown = trail.length || block ? trail : up.slice(0, 1);

  return (
    <div className={`world-map${block ? ' world-map--block' : ''}`} data-tool={tool} data-pan={panHold || tool === 'pan' ? '' : undefined}>
      <div
        ref={boxRef}
        className="world-map__surface"
        role="application"
        aria-label={`${map.name}, a map`}
        tabIndex={block ? -1 : 0}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          if (view) pointers.say(toPic(e));
          onPointerMove(e);
        }}
        onPointerUp={onPointerUp}
        onPointerCancel={() => {
          down.current = null;
          setDrag(null);
        }}
        onPointerLeave={() => {
          setHover(null);
          pointers.say(null);
        }}
        onDragOver={(e) => {
          if (editable && (e.dataTransfer.types.includes('application/x-liferos-world-card') || e.dataTransfer.types.includes('application/x-liferos-world-map'))) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'link';
          }
        }}
        onDrop={onDrop}
      >
        {url === null && <div className="world-map__nopic t-callout">This map’s picture hasn’t reached this device yet. LiferOS keeps asking for it.</div>}
        {size.w > 0 && (
          <svg className="world-map__art" width={size.w} height={size.h}>
            <defs>
              {patterns.map((g) => (
                <pattern key={patternId(g)} id={patternId(g)} patternUnits="userSpaceOnUse" width={pattSize} height={pattSize}>
                  {g.pattern === 'lines' && <path d={`M0 ${pattSize} L${pattSize} 0`} stroke={g.fill} strokeWidth={1.4 / v.scale} />}
                  {g.pattern === 'cross' && <path d={`M0 ${pattSize} L${pattSize} 0 M0 0 L${pattSize} ${pattSize}`} stroke={g.fill} strokeWidth={1.2 / v.scale} />}
                  {g.pattern === 'dots' && <circle cx={pattSize / 2} cy={pattSize / 2} r={1.6 / v.scale} fill={g.fill} />}
                </pattern>
              ))}
            </defs>
            <g transform={`translate(${v.tx} ${v.ty}) scale(${v.scale})`}>
              {url && map.painted?.wrap && [-map.picture.width, map.picture.width].map((ox) => <image key={ox} href={url} x={ox} y={0} width={map.picture.width} height={map.picture.height} opacity={0.5} preserveAspectRatio="none" pointerEvents="none" className="world-map__wrap" />)}
              {url && <image href={url} x={0} y={0} width={map.picture.width} height={map.picture.height} preserveAspectRatio="none" style={carto?.style && STYLE_FILTER[carto.style] ? { filter: STYLE_FILTER[carto.style] } : undefined} />}
              {/* On a planet what's drawn over the picture is shown again a picture's width east and west (the <use>s below), so it runs on past the edges. */}
              <g id={wrapGroupId}>
              {styleSvg && <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: styleSvg }} />}
              {gridSvg && <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: gridSvg }} />}
              {(shown.lanes ?? []).map((l) => {
                if (!R.routeDrawable(l, shownPins)) return null;
                const kind = R.routeKindOf(l.kind, ownKinds);
                const bent = bend?.routeId === l.id && bend.at ? { ...l, via: (l.via ?? []).map((p, i) => (i === bend.index ? { x: bend.at!.x, y: bend.at!.y } : p)) } : l;
                const live = endDrag?.routeId === l.id ? { ...bent, end: endDrag.at } : bent;
                const d = R.pathD(R.routeLine(live, shownPins, ownKinds, wrapW));
                const chosen = sel?.kind === 'lane' && sel.id === l.id;
                return (
                  <g key={l.id} data-hit="lane" data-id={l.id} className="world-map__lane" data-selected={chosen ? '' : undefined}>
                    <path d={d} fill="none" stroke="transparent" strokeWidth={14 / v.scale} />
                    {R.strokesOf(kind, Math.max(R.routeWidth(map.picture), 2 / v.scale)).map((st, i) => (
                      <path key={i} d={d} fill="none" stroke={st.color} strokeOpacity={st.opacity} strokeWidth={st.width} strokeLinecap={st.cap} strokeLinejoin="round" strokeDasharray={st.dash} pointerEvents="none" />
                    ))}
                    {chosen && <path d={d} fill="none" stroke="#ffffff" strokeOpacity={0.9} strokeWidth={1.6 / v.scale} strokeDasharray={`${5 / v.scale} ${4 / v.scale}`} pointerEvents="none" />}
                    {chosen &&
                      editable &&
                      (live.via ?? []).map((p, i) =>
                        'pin' in p ? null : (
                          <circle
                            key={`b${i}`}
                            className="world-map__bend"
                            data-on={bend?.routeId === l.id && bend.index === i ? '' : undefined}
                            cx={p.x}
                            cy={p.y}
                            r={6 / v.scale}
                            strokeWidth={1.6 / v.scale}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              (e.currentTarget as Element).setPointerCapture(e.pointerId);
                              bendDrag.current = { routeId: l.id, index: i };
                              setBend({ routeId: l.id, index: i });
                            }}
                            onPointerMove={(e) => {
                              const b = bendDrag.current;
                              if (!b) return;
                              b.at = toPic(e);
                              setBend({ ...b });
                            }}
                            onPointerUp={() => {
                              const b = bendDrag.current;
                              bendDrag.current = null;
                              if (!b?.at) return;
                              const to = { x: r2(b.at.x), y: r2(b.at.y) };
                              commit((m) => ({ ...m, lanes: (m.lanes ?? []).map((x) => (x.id === b.routeId ? { ...x, via: (x.via ?? []).map((q, j) => (j === b.index ? to : q)) } : x)) }));
                              setBend({ routeId: b.routeId, index: b.index });
                            }}
                          />
                        ),
                      )}
                    {/* Its end in open country: dragged like a bend. */}
                    {chosen && editable && l.end && !l.to && (() => {
                      const at = endDrag?.routeId === l.id ? endDrag.at : l.end;
                      return (
                        <rect
                          className="world-map__bend world-map__routeend"
                          x={at.x - 6 / v.scale}
                          y={at.y - 6 / v.scale}
                          width={12 / v.scale}
                          height={12 / v.scale}
                          strokeWidth={1.6 / v.scale}
                          aria-label="Where the route ends"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            (e.currentTarget as Element).setPointerCapture(e.pointerId);
                            setEndDrag({ routeId: l.id, at: l.end! });
                          }}
                          onPointerMove={(e) => endDrag && setEndDrag({ routeId: endDrag.routeId, at: toPic(e) })}
                          onPointerUp={() => {
                            const ed = endDrag;
                            setEndDrag(null);
                            if (!ed) return;
                            const to = { x: r2(ed.at.x), y: r2(ed.at.y) };
                            commit((m) => ({ ...m, lanes: (m.lanes ?? []).map((x) => (x.id === ed.routeId ? { ...x, end: to } : x)) }));
                          }}
                        />
                      );
                    })()}
                  </g>
                );
              })}
              {tool === 'lane' && routeDraft && shownPins.get(routeDraft.from) && (() => {
                const pts = R.routeStops({ id: 'draft', from: routeDraft.from, to: routeDraft.from, kind: routeKind, via: routeDraft.via }, shownPins).map((p) => p.at).slice(0, -1);
                if (hover) pts.push(hover);
                return <path d={R.pathD(pts)} fill="none" stroke={R.routeKindOf(routeKind, ownKinds).color} strokeWidth={2 / v.scale} strokeDasharray={`${6 / v.scale} ${5 / v.scale}`} pointerEvents="none" />;
              })()}
              {regions.map((g) => {
                const ring = M.ringOf(shown, g, points);
                const chosen = selectedRegion?.id === g.id;
                return (
                  <path
                    key={g.id}
                    d={ringPath(ring)}
                    data-hit="region"
                    data-id={g.id}
                    className="world-map__region"
                    data-selected={chosen ? '' : undefined}
                    fill={g.pattern === 'solid' ? g.fill : g.pattern === 'none' ? 'transparent' : `url(#${patternId(g)})`}
                    fillOpacity={g.pattern === 'solid' ? g.opacity : Math.min(1, g.opacity * 2.5)}
                    stroke={g.fill}
                    strokeOpacity={political && g.realm && !chosen ? 0.45 : 0.9}
                    strokeWidth={chosen ? 2.5 : 1.5}
                    vectorEffect="non-scaling-stroke"
                  />
                );
              })}
              {bordersSvg && <g className="world-map__borders" pointerEvents="none" dangerouslySetInnerHTML={{ __html: bordersSvg }} />}
              {tool === 'territory' && <TerritoryOverlay terr={terr} map={map} hover={hover} />}
              {decos.map((d) => (
                <g key={d.id} data-hit="decoration" data-id={d.id} className="world-map__deco" data-selected={pickedSet.has(d.id) ? '' : undefined}>
                  <rect x={d.x - d.size / 2} y={d.y - d.size / 2} width={d.size} height={d.size} fill="transparent" transform={d.rotation ? `rotate(${d.rotation} ${d.x} ${d.y})` : undefined} />
                  <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: decoMarkup.get(d.id) ?? decorationMarkup(d) }} />
                  {(!!d.inside?.length || !!d.url) && (
                    <g className="world-map__deco-badge" pointerEvents="none">
                      <circle cx={d.x + d.size * 0.42} cy={d.y - d.size * 0.42} r={8 / v.scale} />
                      <text x={d.x + d.size * 0.42} y={d.y - d.size * 0.42} fontSize={9 / v.scale} textAnchor="middle" dominantBaseline="central">{d.inside?.length ? (d.lock ? '🔒' : d.inside.length) : '↗'}</text>
                    </g>
                  )}
                  {(d.mapId || d.cardId) && <title>{d.mapId ? `${decoName(d) || 'This'} · double-click to go into ${ow.mapsById.get(d.mapId)?.name ?? 'its map'}` : `${decoName(d)} · double-click to open its card`}</title>}
                </g>
              ))}
              {decos.some((d) => decoName(d)) && <g className="world-map__deco-names" pointerEvents="none" dangerouslySetInnerHTML={{ __html: decos.map((d) => decorationNameMarkup(d, decoName(d), shown.carto?.style === 'night')).join('') }} />}
              {regions.map((g) => {
                if (!g.label) return null;
                const c = M.ringCentre(M.ringOf(shown, g, points));
                return <React.Fragment key={`l-${g.id}`}>{labelText(g.label.text, c.x + g.label.dx, c.y + g.label.dy, g.label.style, { 'data-hit': 'region-label', 'data-id': g.id, className: 'world-map__label' } as React.SVGProps<SVGTextElement>)}</React.Fragment>;
              })}
              {labels.map((l) => {
                const props = { 'data-hit': 'label', 'data-id': l.id, className: 'world-map__label', 'data-selected': sel?.kind === 'label' && sel.id === l.id ? '' : undefined } as React.SVGProps<SVGTextElement>;
                const d = labelPathD(l);
                return <React.Fragment key={l.id}>{d ? curvedLabel(l, d, props) : labelText(l.text, l.x, l.y, l.style, props)}</React.Fragment>;
              })}
              {journeyLegs.length > 0 && <JourneyPaths drawn={journeyLegs} editing={journeys.editing} />}
              </g>
              {wrapW > 0 && [-wrapW, wrapW].map((ox) => <use key={ox} href={`#${wrapGroupId}`} x={ox} y={0} pointerEvents="none" opacity={0.6} />)}
              {furnitureSvg && <g className="world-map__furniture" pointerEvents="none" data-movable={editable && tool === 'select' ? '' : undefined} dangerouslySetInnerHTML={{ __html: furnitureSvg }} />}
              {pathFor && pathFor.points.length > 0 && (
                <polyline className="world-map__route" points={[...pathFor.points, ...(hover ? [hover] : [])].map((p) => `${p.x},${p.y}`).join(' ')} vectorEffect="non-scaling-stroke" />
              )}
              {drawingPts.length > 0 && (
                <polyline
                  className="world-map__drawing"
                  points={[...drawingPts, ...(hover ? [hoverSnap?.at ?? hover] : [])].map((p) => `${p.x},${p.y}`).join(' ')}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {route && route.points.length > 0 && (
                <polyline
                  className="world-map__route"
                  points={[...route.points, ...(!route.done && hover ? [hover] : [])].map((p) => `${p.x},${p.y}`).join(' ')}
                  vectorEffect="non-scaling-stroke"
                />
              )}
            </g>
            {/* On top, at screen size: corners of the chosen region, where a click would snap, the drawing's corners. */}
            <g>
              {editable && selectedRegion &&
                selectedRegion.points.map((id) => {
                  const p = points.get(id);
                  if (!p) return null;
                  const s = M.toScreen(v, p);
                  const isShared = shared.has(id);
                  const chosen = sel?.kind === 'corner' && sel.pointId === id;
                  return isShared ? (
                    <rect key={id} data-hit="corner" data-id={id} data-region={selectedRegion.id} className="world-map__corner world-map__corner--shared" data-selected={chosen ? '' : undefined} x={s.x - 5} y={s.y - 5} width={10} height={10} transform={`rotate(45 ${s.x} ${s.y})`} />
                  ) : (
                    <circle key={id} data-hit="corner" data-id={id} data-region={selectedRegion.id} className="world-map__corner" data-selected={chosen ? '' : undefined} cx={s.x} cy={s.y} r={5} />
                  );
                })}
              {drawingPts.map((p, i) => {
                const s = M.toScreen(v, p);
                return <circle key={i} className="world-map__step" data-first={i === 0 ? '' : undefined} cx={s.x} cy={s.y} r={i === 0 ? 6 : 4} />;
              })}
              {hoverSnap && (() => {
                const s = M.toScreen(v, hoverSnap.at);
                return <circle className="world-map__snap" cx={s.x} cy={s.y} r={8} />;
              })()}
              {route?.points.map((p, i) => {
                const s = M.toScreen(v, p);
                return <circle key={`r${i}`} className="world-map__step world-map__step--route" cx={s.x} cy={s.y} r={3.5} />;
              })}
              {decos.filter((d) => pickedSet.has(d.id)).map((d) => {
                const a = (d.rotation * Math.PI) / 180;
                const h = d.size / 2 + 2 / v.scale;
                const corners = [[-h, -h], [h, -h], [h, h], [-h, h]].map(([cx, cy]) => M.toScreen(v, { x: d.x + cx! * Math.cos(a) - cy! * Math.sin(a), y: d.y + cx! * Math.sin(a) + cy! * Math.cos(a) }));
                return <polygon key={`sel-${d.id}`} className="world-map__deco-sel" points={corners.map((p) => `${p.x},${p.y}`).join(' ')} />;
              })}
              {box && <rect className="world-map__box" x={Math.min(box.a.x, box.b.x)} y={Math.min(box.a.y, box.b.y)} width={Math.abs(box.b.x - box.a.x)} height={Math.abs(box.b.y - box.a.y)} />}
              {pathFor?.points.map((p, i) => {
                const s = M.toScreen(v, p);
                return <circle key={`lp${i}`} className="world-map__step" data-first={i === 0 ? '' : undefined} cx={s.x} cy={s.y} r={4} />;
              })}
            </g>
          </svg>
        )}

        {clusters.map((c) => {
          if (c.ids.length > 1) {
            return (
              <button
                key={c.ids.join('+')}
                type="button"
                className="world-map__cluster"
                style={{ left: c.x, top: c.y }}
                aria-label={`${c.ids.length} pins here; zoom in to see them`}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerEnter={() => setHoverCluster(c.ids.join('+'))}
                onPointerLeave={() => setHoverCluster((h) => (h === c.ids.join('+') ? null : h))}
                onClick={() => setView((cur) => (cur ? M.zoomAround(cur, 2.5, c.x, c.y, minScale) : cur))}
              >
                {c.ids.length}
              </button>
            );
          }
          const copy = c.ids[0]!.includes('@');
          const p = pins.find((x) => x.id === c.ids[0]!.split('@')[0]);
          if (!p) return null;
          const { card, type, tone, name } = pinFor(p);
          const px = M.PIN_PX[p.size];
          const chosen = sel?.kind === 'pin' && sel.id === p.id;
          if (small && p.size === 's' && !chosen) {
            return <span key={c.ids[0]} data-hit="pin" data-id={p.id} className="world-map__dot" style={{ left: c.x, top: c.y, ['--world-tone' as string]: tone }} title={name} />;
          }
          return (
            <div
              key={c.ids[0]}
              data-copy={copy ? '' : undefined}
              ref={(el) => {
                if (copy) return;
                if (el) pinEls.current.set(p.id, el);
                else pinEls.current.delete(p.id);
              }}
              data-hit="pin"
              data-id={p.id}
              className="world-map__pin"
              data-selected={chosen ? '' : undefined}
              data-leads={p.mapId ? '' : undefined}
              style={{ left: c.x, top: c.y, ['--world-tone' as string]: tone, ['--pin' as string]: `${px}px` }}
              title={p.mapId ? `${name} · double-click to go into ${names.map(p.mapId) ?? 'its map'}` : name}
            >
              <span className="world-map__pin-face" data-asset={S.pinAssetOf(p) ? '' : undefined} data-star={p.star ?? undefined} data-from={tool === 'lane' && routeDraft && (routeDraft.from === p.id || routeDraft.via.some((x) => 'pin' in x && x.pin === p.id)) ? '' : undefined}>
                {S.pinAssetOf(p) ? <img src={assetTile(S.pinAssetOf(p)!.id, S.pinAssetOf(p)!.fill ? { fill: S.pinAssetOf(p)!.fill } : {}, px * 2)} alt="" width={px} height={px} draggable={false} /> : card ? <CardFace card={card} type={type} size={px - 4} /> : <TypeGlyph icon={p.icon ?? (p.mapId ? 'globe' : 'map-pin')} size={Math.round(px * 0.5)} />}
                {p.mapId && <span className="world-map__pin-leads" aria-hidden="true"><MapIcon size={9} /></span>}
              </span>
              {!small && <span className="world-map__pin-name">{name}</span>}
            </div>
          );
        })}
        {/* Comments pinned to spots, and the others' pointers. */}
        {!block && size.w > 0 && (
          <SpotComments
            ow={ow}
            comments={shown.comments ?? []}
            toScreen={(p) => M.toScreen(v, p)}
            canWrite={editable}
            draft={commentDraft}
            onDraftDone={() => setCommentDraft(null)}
            showResolved={showResolved || tool === 'comment'}
            change={(fn) => commit((m) => { const comments = fn(m.comments ?? []); const { comments: _c, ...rest } = m; return comments.length ? { ...rest, comments } : (rest as M.WorldMap); })}
          />
        )}
        {!block && pointers.peers.length > 0 && <LivePointers peers={pointers.peers} toScreen={(p) => M.toScreen(v, p)} />}
        {!block && <LiveHere peers={pointers.peers} />}
        {/* Journeys' stops, chips and the traveller sit over the pins, so a stop at a pin can still be taken hold of. */}
        {!block && size.w > 0 && (journeyLegs.length > 0 || journeys.playing) && (
          <svg className="world-map__over" width={size.w} height={size.h}>
            <JourneyMarks ow={ow} map={map} view={v} drawn={journeyLegs} editable={editable} onProblem={setProblem} />
          </svg>
        )}
        {hoverCluster && hoverCluster.ids.length > 1 && (
          <div className="menu-surface world-map__cluster-list" style={{ left: hoverCluster.x + 18, top: hoverCluster.y - 10 }}>
            {hoverCluster.ids.slice(0, 12).map((id) => {
              const p = map.pins.find((x) => x.id === id.split('@')[0]);
              return p ? <div key={id} className="menu-item">{pinFor(p).name}</div> : null;
            })}
            {hoverCluster.ids.length > 12 && <div className="menu-label">and {hoverCluster.ids.length - 12} more</div>}
          </div>
        )}
      </div>

      {/* ---- Over the map ---- */}

      {(!block || trailShown.length > 0) && (
        <nav className="world-map__crumbs" aria-label="Maps this one is inside">
          {trailShown.map((m) => (
            <React.Fragment key={m.id}>
              <button type="button" onClick={() => (trail.length ? openMapUp(m.id) : openMap(m.id))}>
                {m.name}
              </button>
              <span aria-hidden="true">›</span>
            </React.Fragment>
          ))}
          {!block && <span className="world-map__crumbs-here">{map.name}</span>}
        </nav>
      )}

      {block ? (
        <>
        <InsideDialog ow={ow} deco={(map.decorations ?? []).find((d) => d.id === reading) ?? null} title={(() => { const d = (map.decorations ?? []).find((x) => x.id === reading); return d ? d.name || (d.cardId && ow.byId.get(d.cardId)?.name) || assetById(d.asset)?.name || 'What’s inside' : ''; })()} onClose={() => setReading(null)} />
        <div className="world-map__blockbar">
          <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => zoomBy(1.5)}>
            <Plus size={14} />
          </button>
          <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.5)}>
            <Minus size={14} />
          </button>
          <button type="button" className="icon-btn" aria-label="Show the whole map" onClick={() => setView(fitAll())}>
            <LocateFixed size={14} />
          </button>
          <button type="button" className="btn-modern-secondary world-map__open" onClick={() => openMap(map.id)}>
            <MapIcon size={13} /> Open {map.name}
          </button>
        </div>
        </>
      ) : (
        <>
          <div className="world-map__topright">
            {editable && (
              <button type="button" className="btn-modern-secondary world-map__btn" aria-pressed={tool === 'stamp'} onClick={() => chooseTool(tool === 'stamp' ? 'select' : 'stamp')} title="Decorate the map with LiferOS’s assets (A)">
                <Stamp size={13} /> Assets
              </button>
            )}
            <button type="button" className="btn-modern-secondary world-map__btn" aria-expanded={cartoOpen} onClick={() => setCartoOpen((o) => !o)} title="Style, frame, title, compass, scale bar, legend and grid">
              <Compass size={13} /> Map maker
            </button>
            {editable && onPaint && (
              <button type="button" className="btn-modern-secondary world-map__btn" onClick={onPaint} title="Paint land, sea, terrain, rivers and roads">
                <Brush size={13} /> Paint
              </button>
            )}
            {editable && onSky && (
              <button type="button" className="btn-modern-secondary world-map__btn" onClick={onSky} title={map.sky?.kind === 'system' ? 'The star system: its star, worlds, moons, belts, stations and orbits' : 'The sky: the galaxy, nebulae and star field, and star systems scattered on it'}>
                {map.sky?.kind === 'system' ? <Orbit size={13} /> : <Sparkles size={13} />} {map.sky?.kind === 'system' ? 'System' : 'Sky'}
              </button>
            )}
            {editable && onCity && (
              <button type="button" className="btn-modern-secondary world-map__btn" onClick={onCity} title="Change the city: streets, walls, buildings, districts, landmarks, or generate it again">
                <Castle size={13} /> City
              </button>
            )}
            {editable && onFloor && (
              <button type="button" className="btn-modern-secondary world-map__btn" onClick={onFloor} title="Change the floor plan: walls, rooms, doors, windows and floors, or generate the storey again">
                <Home size={13} /> Floor plan
              </button>
            )}
            <button type="button" className="btn-modern-secondary world-map__btn" aria-expanded={layersOpen} onClick={() => setLayersOpen((o) => !o)}>
              <Layers size={13} /> Layers
            </button>
            <button type="button" className="icon-btn world-map__btn" aria-label={focus ? 'Leave focus' : 'Focus on the map'} title={focus ? 'Leave focus (F)' : 'Focus on the map (F)'} onClick={() => setFocus((f) => !f)}>
              {focus ? <Minimize size={14} /> : <Maximize size={14} />}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger render={<button type="button" className="icon-btn world-map__btn" aria-label="More for this map" />}>
                <MoreHorizontal size={14} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{map.name}</DropdownMenuLabel>
                  {editable && (
                    <DropdownMenuItem onClick={() => setDialog('rename')}>
                      <Pencil size={13} /> Rename…
                    </DropdownMenuItem>
                  )}
                  {editable && !map.painted && !map.city && !map.sky && (
                    <DropdownMenuItem onClick={() => pictureInput.current?.click()}>
                      <ImagePlus size={13} /> Change the picture…
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onClick={() => setDialog('scale')}>
                    <Ruler size={13} /> Scale and travel speeds…
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setPrintOpen(true)}>
                    <Download size={13} /> Save as a picture…
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                {editable && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={async () => {
                        if (!(await confirmAction({ title: `Delete ${map.name}?`, description: 'The map, its picture and everything on it go, for everyone in this world. Its cards stay.', confirmLabel: 'Delete map' }))) return;
                        await deleteMap(map.id).catch((e) => setProblem(errorText(e)));
                        setWorldsNav({ view: 'maps', mapId: null, mapTrail: [] });
                      }}
                    >
                      <Trash2 size={13} /> Delete map…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={pictureInput}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                try {
                  setProblem('');
                  const pic = await mapPicture(file, M.MAP_LIMITS.side, M.MAP_LIMITS.thumb);
                  const fileId = await putWorldFile(map.worldId, pic.blob);
                  const old = map.picture.fileId;
                  commit((m) => ({ ...M.rescaleTo(m, { fileId, width: pic.width, height: pic.height, type: pic.blob.type }), thumb: pic.thumb || m.thumb }));
                  placedFor.current = null;
                  void removeWorldFile(map.worldId, old);
                } catch (err) {
                  setProblem(errorText(err));
                }
              }}
            />
          </div>

          {cartoOpen && <CartographyPanel map={map} editable={editable} commit={commit} onClose={() => setCartoOpen(false)} found={legendFound} />}
          {tool === 'stamp' && editable && <AssetPanel stamp={stamp} onStamp={setStamp} onClose={() => chooseTool('select')} genre={ow.world.genre} own={{ worldId: ow.world.id, canEdit: ow.canEdit, assets: ow.world.assets ?? [], maps: ow.maps, version: ow.assetsVersion }} />}
          {tool === 'journey' && <JourneyPanel ow={ow} map={map} editable={editable} onClose={() => chooseTool('select')} />}
          {journeys.playing && <PlaybackBar ow={ow} map={map} />}
          <PrintDialog open={printOpen} onOpenChange={setPrintOpen} map={map} hasJourneys={ow.journeys.some((j) => !j.hidden && j.stops.some((s) => s.mapId === map.id))} onSave={(k, o) => exportMapPicture(map, ow, k, o)} />
          {layersOpen && <LayersPanel map={map} editable={editable} layerId={layerId} onLayer={setLayerId} commit={commit} onClose={() => setLayersOpen(false)} />}

          {editable && !inspectorHeld && sel?.kind === 'decoration' && (
            <DecorationInspector
              map={map}
              ids={picked.length ? picked : [sel.id]}
              commit={commit}
              nudge={16 / v.scale}
              onClose={() => { setPicked([]); setSel(null); }}
              onSelect={(ids) => { setPicked(ids); setSel(ids.length ? { kind: 'decoration', id: ids[0]! } : null); }}
              links={(() => {
                const d = (map.decorations ?? []).find((x) => x.id === sel.id);
                if (!d) return null;
                const setDeco = (patch: (x: M.MapDecoration) => M.MapDecoration) => commit((m) => ({ ...m, decorations: (m.decorations ?? []).map((x) => (x.id === d.id ? patch(x) : x)) }));
                return (
                  <>
                    <TextRow label="Its name on the map" value={d.name ?? ''} placeholder={d.cardId ? ow.byId.get(d.cardId)?.name ?? 'A name' : 'A name, shown under it'} onChange={(text) => setDeco((x) => { const { name: _n, ...rest } = x; return text.trim() ? { ...rest, name: text.trim() } : rest; })} />
                    <LayerAndLinks ow={ow} map={map} item={d} onChange={(patch) => setDeco((x) => patchLinks(x, patch))} />
                    <InsideFields ow={ow} deco={d} storage={!!assetById(d.asset)?.indoor?.storage} onChange={setDeco} onOpen={() => setReading(d.id)} />
                    {d.mapId && (
                      <button type="button" className="btn-modern-secondary" onClick={() => enterMap(d.mapId!, d)}>
                        <MapIcon size={13} /> Go into {ow.mapsById.get(d.mapId)?.name ?? 'its map'}
                      </button>
                    )}
                  </>
                );
              })()}
            />
          )}
          {editable && sel?.kind === 'lane' && (map.lanes ?? []).some((l) => l.id === sel.id) && (
            <RouteInspector
              ow={ow}
              map={map}
              route={(map.lanes ?? []).find((l) => l.id === sel.id)!}
              bend={bend?.routeId === sel.id ? bend.index : null}
              commit={commit}
              onRemove={() => removeSelected(sel)}
              onClose={() => {
                setSel(null);
                setBend(null);
              }}
              onKinds={() => setKindsOpen(true)}
            />
          )}
          {tool === 'lane' && editable && (
            <div className="world-map__hint glass world-map__lanehint" onPointerDown={(e) => e.stopPropagation()}>
              <span>{routeDraft ? 'Click pins it stops at and points it bends through; click the last pin again, double-click or press Enter to finish (it ends at the last pin, or where you last clicked in open country). Backspace takes a point back, Escape stops.' : 'Click the pin a route starts at.'}</span>
              <RouteKindSelect world={ow.world} value={routeKind} label="Kind of route to draw" onChange={setRouteKind} />
              <button type="button" className="btn-modern-ghost" onClick={() => setKindsOpen(true)}>
                Your own kinds…
              </button>
            </div>
          )}
          <RouteKindsDialog open={kindsOpen} onOpenChange={setKindsOpen} world={ow.world} />
          {editable && !inspectorHeld && sel && sel.kind !== 'decoration' && sel.kind !== 'lane' && (sel.kind !== 'corner' || selectedRegion) && (
            <Inspector
              ow={ow}
              map={map}
              sel={sel}
              pin={selectedPin}
              region={regionOfSel}
              label={selectedLabel}
              corner={sel.kind === 'corner' ? { regionId: sel.regionId, pointId: sel.pointId, shared: shared.has(sel.pointId) } : undefined}
              commit={commit}
              labelSize={Math.round(Math.max(12, 18 / v.scale))}
              onClose={() => setSel(null)}
              onRemove={() => removeSelected(sel)}
              onEnter={(target) => enterMap(target)}
              onSelect={setSel}
              onDrawPath={(labelId) => setPathFor({ labelId, points: [] })}
            />
          )}
          {!editable && sel?.kind === 'pin' && selectedPin?.mapId && (
            <div className="world-map__inspector hud-panel">
              <button type="button" className="btn-modern-secondary" onClick={() => enterMap(selectedPin.mapId!, selectedPin)}>
                <MapIcon size={13} /> Go into {names.map(selectedPin.mapId)}
              </button>
            </div>
          )}

          {route && <MeasureCard map={map} ow={ow} route={route.points} editable={editable} speeds={ow.speeds} onClear={() => setRoute(null)} onScale={(scale) => commit((m) => ({ ...m, scale }))} />}

          {ask && <PinAsk ow={ow} map={map} at={ask.screen} onClose={() => setAsk(null)} onChoose={(pin) => {
            const id = M.mapId('pin');
            commit((m) => ({ ...m, pins: [...m.pins, { id, layerId, x: ask.at.x, y: ask.at.y, size: 'm', ...pin }] }));
            setSel({ kind: 'pin', id });
            dropAnimation.current = id;
            setAsk(null);
          }} />}

          {pathFor && <div className="world-map__hint glass">Click along where the words should run; double-click or Enter to finish, Escape to stop.</div>}
          {map.floor && !block && <StoreyBar ow={ow} map={map} editable={editable} />}
          <InsideDialog ow={ow} deco={(map.decorations ?? []).find((d) => d.id === reading) ?? null} title={(() => { const d = (map.decorations ?? []).find((x) => x.id === reading); return d ? d.name || (d.cardId && ow.byId.get(d.cardId)?.name) || assetById(d.asset)?.name || 'What’s inside' : ''; })()} onClose={() => setReading(null)} />
          {tool === 'territory' && editable && (
            <TerritoryPanel
              terr={terr}
              map={map}
              onMake={() => {
                const id = terr.make(commit);
                if (id) {
                  chooseTool('select');
                  setSel({ kind: 'region', id });
                }
              }}
            />
          )}
          {tool === 'comment' && editable && (
            <div className="world-map__hint glass" onPointerDown={(e) => e.stopPropagation()}>
              <span>{commentDraft ? 'Write your comment, then Comment (Ctrl+Enter).' : 'Click where your comment goes. Click a comment to read it, reply, or resolve it.'}</span>
              <label className="world-site__check">
                <input type="checkbox" checked={showResolved} onChange={() => setShowResolved(!showResolved)} /> Keep resolved ones showing
              </label>
            </div>
          )}
          {tool === 'region' && (
            <div className="world-map__hint glass">
              {drawing ? 'Click to add corners; click the first one, double-click or press Enter to finish. Backspace takes the last one back.' : 'Click to start a region. Start on another region’s corner or edge and the two share that border.'}
            </div>
          )}

          <div className="world-map__tools glass" role="toolbar" aria-label="Map tools">
            {([
              ['select', 'Select and move', 'V', MousePointer2],
              ['pin', 'Pin', 'P', MapPin],
              ['region', 'Region', 'R', Pentagon],
              ['label', 'Label', 'T', Type],
              ['stamp', 'Assets', 'A', Stamp],
              ['journey', 'Journeys', 'J', Route],
              ['lane', 'Routes between pins', 'L', Waypoints],
              ...(!map.floor ? ([['territory', 'Paint a nation', 'B', Flag]] as const) : []),
              ['comment', 'Comment on a spot', 'C', MessageSquare],
              ['measure', 'Measure', 'M', Ruler],
              ['pan', 'Move around', 'H, or hold Space', Hand],
            ] as const)
              .filter(([t]) => editable || t === 'select' || t === 'measure' || t === 'pan' || t === 'journey')
              .map(([t, label, key, Icon]) => (
                <button key={t} type="button" className="world-map__tool" aria-pressed={tool === t} aria-label={label} title={`${label} (${key})`} onClick={() => chooseTool(t)}>
                  <Icon size={16} />
                </button>
              ))}
            <span className="world-map__tools-sep" aria-hidden="true" />
            {editable && (
              <>
                <button type="button" className="world-map__tool" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!history.current.past.length} onClick={undo}>
                  <Undo2 size={16} />
                </button>
                <button type="button" className="world-map__tool" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!history.current.future.length} onClick={redo}>
                  <Redo2 size={16} />
                </button>
              </>
            )}
            <button type="button" className="world-map__tool" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomBy(1 / 1.4)}>
              <Minus size={16} />
            </button>
            <span className="world-map__zoom" aria-live="polite">{Math.round((v.scale / fit.scale) * 100)}%</span>
            <button type="button" className="world-map__tool" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomBy(1.4)}>
              <Plus size={16} />
            </button>
            <button type="button" className="world-map__tool" aria-label="Fit the map" title="Fit (0)" onClick={() => setView(fitStart())}>
              <LocateFixed size={16} />
            </button>
          </div>

          {problem && (
            <div className="world-map__problem" role="alert">
              {problem}
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setProblem('')}>
                <X size={12} />
              </button>
            </div>
          )}

          <RenameDialog open={dialog === 'rename'} onOpenChange={(o) => !o && setDialog(null)} name={map.name} onSave={(name) => commit((m) => ({ ...m, name }))} />
          <ScaleDialog open={dialog === 'scale'} onOpenChange={(o) => !o && setDialog(null)} ow={ow} map={map} editable={editable} onScale={(scale) => commit((m) => ({ ...m, ...(scale ? { scale } : { scale: undefined }) }))} />
        </>
      )}
    </div>
  );
};

// ---- Layers ---------------------------------------------------------------------------------------------------------

const LayersPanel: React.FC<{ map: M.WorldMap; editable: boolean; layerId: string; onLayer: (id: string) => void; commit: (c: (m: M.WorldMap) => M.WorldMap) => void; onClose: () => void }> = ({ map, editable, layerId, onLayer, commit, onClose }) => {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as Element).closest?.('.world-map__topright')) onClose();
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [onClose]);
  const count = (id: string) => map.pins.filter((p) => p.layerId === id).length + map.regions.filter((g) => g.layerId === id).length + map.labels.filter((l) => l.layerId === id).length;
  // Shown top first: the top layer is drawn last.
  const shownLayers = [...map.layers].reverse();
  return (
    <div ref={ref} className="menu-surface world-map__layers" role="group" aria-label="Layers">
      <div className="menu-label">Layers · new things go on the one marked</div>
      {shownLayers.map((l) => (
        <div key={l.id} className="world-map__layer" data-active={l.id === layerId ? '' : undefined}>
          <button type="button" className="icon-btn" aria-label={l.hidden ? `Show ${l.name}` : `Hide ${l.name}`} onClick={() => commit((m) => ({ ...m, layers: m.layers.map((x) => (x.id === l.id ? { ...x, hidden: !x.hidden || undefined } : x)) }))}>
            {l.hidden ? <EyeOff size={13} /> : <Eye size={13} />}
          </button>
          {renaming === l.id ? (
            <input
              className="crm-input world-map__layer-input"
              autoFocus
              value={draft}
              maxLength={60}
              aria-label="Layer name"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setRenaming(null);
              }}
              onBlur={() => {
                if (draft.trim() && draft.trim() !== l.name) commit((m) => ({ ...m, layers: m.layers.map((x) => (x.id === l.id ? { ...x, name: draft.trim() } : x)) }));
                setRenaming(null);
              }}
            />
          ) : (
            <button type="button" className="world-map__layer-name" onClick={() => onLayer(l.id)} onDoubleClick={() => editable && (setRenaming(l.id), setDraft(l.name))} title={editable ? 'Click to draw on it; double-click to rename' : undefined}>
              {l.name}
              <span className="t-footnote"> · {count(l.id)}</span>
            </button>
          )}
          {editable && (
            <>
              <button type="button" className="icon-btn" aria-label={`Move ${l.name} up`} onClick={() => commit((m) => M.moveLayer(m, l.id, 1))}>
                <ChevronUp size={13} />
              </button>
              <button type="button" className="icon-btn" aria-label={`Move ${l.name} down`} onClick={() => commit((m) => M.moveLayer(m, l.id, -1))}>
                <ChevronDown size={13} />
              </button>
              <button type="button" className="icon-btn" aria-label={`Rename ${l.name}`} onClick={() => (setRenaming(l.id), setDraft(l.name))}>
                <Pencil size={12} />
              </button>
              {map.layers.length > 1 && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Delete ${l.name}`}
                  onClick={async () => {
                    const n = count(l.id);
                    if (n && !(await confirmAction({ title: `Delete the layer ${l.name}?`, description: `What’s on it (${n}) moves to the layer next to it.`, confirmLabel: 'Delete layer' }))) return;
                    commit((m) => M.removeLayer(m, l.id));
                  }}
                >
                  <Trash2 size={12} />
                </button>
              )}
            </>
          )}
        </div>
      ))}
      {editable && (
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            const id = M.mapId('layer');
            commit((m) => M.addLayer(m, `Layer ${m.layers.length + 1}`, id));
            onLayer(id);
            setRenaming(id);
            setDraft(`Layer ${map.layers.length + 1}`);
          }}
        >
          <Plus size={13} /> New layer
        </button>
      )}
    </div>
  );
};

// ---- What a new pin is ------------------------------------------------------------------------------------------------

const PinAsk: React.FC<{ ow: OpenWorld; map: M.WorldMap; at: M.XY; onClose: () => void; onChoose: (pin: Partial<M.MapPin>) => void }> = ({ ow, map, at, onClose, onChoose }) => {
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
  const onMap = new Set(map.pins.map((p) => p.cardId).filter(Boolean));
  const cards = ow.cards
    .filter((c) => !query || c.name.toLowerCase().includes(query) || c.aliases.some((a) => a.toLowerCase().includes(query)))
    .sort((a, b) => Number(onMap.has(a.id)) - Number(onMap.has(b.id)) || a.name.localeCompare(b.name))
    .slice(0, 7);
  const maps = ow.maps.filter((m) => m.id !== map.id && (!query || m.name.toLowerCase().includes(query))).slice(0, 3);
  const tops = ow.world.types.filter((t) => !t.parentId);
  const makeCard = async (typeId: string) => {
    const name = q.trim();
    const id = newId('card');
    await saveCard({ id, worldId: ow.world.id, name, typeId, html: typeOf(ow.world, typeId)?.template ?? '', aliases: [], values: {} });
    onChoose({ cardId: id });
  };
  return (
    <div ref={ref} className="menu-surface world-map__ask" style={{ left: Math.max(8, at.x - 140), top: at.y + 14 }} role="group" aria-label="What’s here?">
      <input
        className="crm-input"
        autoFocus
        placeholder="Who or what is here?"
        aria-label="Who or what is here?"
        value={q}
        maxLength={M.MAP_LIMITS.text}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          if (e.key === 'Enter' && cards[0] && query) onChoose({ cardId: cards[0].id });
        }}
      />
      {cards.map((c) => (
        <button key={c.id} type="button" className="menu-item" onClick={() => onChoose({ cardId: c.id })}>
          <CardFace card={c} type={typeOf(ow.world, c.typeId)} size={20} />
          <span style={{ flex: 1, minWidth: 0 }}>{c.name}</span>
          {onMap.has(c.id) && <span className="menu-item__sub">on this map</span>}
        </button>
      ))}
      {maps.map((m) => (
        <button key={m.id} type="button" className="menu-item" onClick={() => onChoose({ mapId: m.id, icon: 'globe' })}>
          <MapIcon size={14} />
          <span style={{ flex: 1, minWidth: 0 }}>Into {m.name}</span>
          <span className="menu-item__sub">a map</span>
        </button>
      ))}
      {q.trim() && (
        <>
          <div className="menu-separator" />
          <div className="menu-label">Make “{q.trim()}” a…</div>
          <div className="world-typepick" style={{ padding: '0 0.4rem 0.3rem' }}>
            {tops.map((t) => (
              <button key={t.id} type="button" className="world-typepick__item" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color] }} onClick={() => void makeCard(t.id)}>
                <TypeGlyph icon={t.icon} size={12} /> {t.name}
              </button>
            ))}
          </div>
          <button type="button" className="menu-item" onClick={() => onChoose({ name: q.trim() })}>
            <MapPin size={14} /> Just a name on the map
          </button>
        </>
      )}
    </div>
  );
};

// ---- The chosen thing -----------------------------------------------------------------------------------------------

const Swatches: React.FC<{ value: string; colours: readonly string[]; onPick: (c: string) => void; label: string }> = ({ value, colours, onPick, label }) => (
  <div className="world-map__swatches" role="radiogroup" aria-label={label}>
    {colours.map((c) => (
      <button key={c} type="button" role="radio" aria-checked={value.toUpperCase() === c.toUpperCase()} aria-label={c} className="world-map__swatch" style={{ background: c }} onClick={() => onPick(c)} />
    ))}
    <label className="world-map__swatch world-map__swatch--own" title="Your own colour">
      <input type="color" value={value} aria-label={`${label}: your own`} onChange={(e) => onPick(e.target.value.toUpperCase())} />
    </label>
  </div>
);

const LabelStyleFields: React.FC<{ style: M.LabelStyle; onChange: (s: M.LabelStyle) => void }> = ({ style, onChange }) => (
  <>
    <div className="world-map__row">
      <SegmentedControl
        ariaLabel="Lettering"
        size="small"
        value={style.font}
        onChange={(font) => onChange({ ...style, font })}
        options={[
          { value: 'serif', label: 'Serif' },
          { value: 'sans', label: 'Sans' },
          { value: 'hand', label: 'Hand' },
          { value: 'mono', label: 'Mono' },
        ]}
      />
    </div>
    <div className="world-map__row">
      <button type="button" className="world-option" aria-pressed={!!style.bold} onClick={() => onChange({ ...style, bold: !style.bold || undefined })}><b>B</b></button>
      <button type="button" className="world-option" aria-pressed={!!style.italic} onClick={() => onChange({ ...style, italic: !style.italic || undefined })}><i>I</i></button>
    </div>
    <NumberRow label="Spacing" value={Math.round((style.spacing ?? (style.spaced ? 0.28 : 0)) * 100)} min={0} max={150} slider onChange={(n) => onChange((({ spaced: _s, ...rest }) => ({ ...rest, spacing: n / 100 }))(style))} />
    <NumberRow label="Size" value={style.size} min={4} max={600} onChange={(size) => onChange({ ...style, size })} />
    <NumberRow label="Turn" value={style.rotation} min={-180} max={180} unit="°" onChange={(rotation) => onChange({ ...style, rotation })} />
    <div className="world-map__field">
      <span>Colour</span>
      <Swatches label="Letters’ colour" value={style.color} colours={['#1F1A14', '#F5EFE2', '#7A1F1F', '#1E3A5F', '#2F4F2F']} onPick={(color) => onChange({ ...style, color })} />
    </div>
    <div className="world-map__field">
      <span>Outline</span>
      <Swatches label="Outline colour" value={style.outline} colours={['#F5EFE2', '#1F1A14', '#FFFFFF']} onPick={(outline) => onChange({ ...style, outline })} />
    </div>
    <NumberRow label="Outline" value={style.outlineWidth} min={0} max={10} onChange={(outlineWidth) => onChange({ ...style, outlineWidth })} slider />
  </>
);

/** A number that's typed or slid; it's saved when the person stops (Enter, leaving the box, letting go). */
const NumberRow: React.FC<{ label: string; value: number; min: number; max: number; unit?: string; slider?: boolean; step?: number; onChange: (n: number) => void }> = ({ label, value, min, max, unit, slider, step = 1, onChange }) => {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const done = (raw: string) => {
    const n = Number(raw.replace(',', '.'));
    if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
    else setDraft(String(value));
  };
  return (
    <label className="world-map__field">
      <span>{label}</span>
      {slider ? (
        <input type="range" min={min} max={max} step={step} value={draft} onChange={(e) => setDraft(e.target.value)} onPointerUp={(e) => done((e.target as HTMLInputElement).value)} onKeyUp={(e) => done((e.target as HTMLInputElement).value)} aria-label={label} />
      ) : (
        <input className="crm-input world-map__num" inputMode="decimal" value={draft} aria-label={label} onChange={(e) => setDraft(e.target.value)} onBlur={(e) => done(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
      )}
      {unit && <span className="t-footnote">{unit}</span>}
    </label>
  );
};

const TextRow: React.FC<{ label: string; value: string; placeholder?: string; onChange: (v: string) => void; autoFocus?: boolean }> = ({ label, value, placeholder, onChange, autoFocus }) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="crm-input"
      aria-label={label}
      placeholder={placeholder}
      value={draft}
      autoFocus={autoFocus}
      maxLength={M.MAP_LIMITS.text}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => autoFocus && e.target.select()}
      onBlur={() => draft !== value && onChange(draft)}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />
  );
};

const LayerAndLinks: React.FC<{ ow: OpenWorld; map: M.WorldMap; item: { layerId: string; cardId?: string; mapId?: string; name?: string; star?: S.StarKind; asset?: string; body?: string; url?: string }; onChange: (patch: { layerId?: string; cardId?: string | null; mapId?: string | null; url?: string | null }) => void; noCard?: boolean }> = ({ ow, map, item, onChange, noCard }) => {
  const { me } = usePeople();
  const [makingCity, setMakingCity] = useState(false);
  return (
  <>
    {!noCard && (
      <label className="world-map__field">
        <span>Card</span>
        <select className="world-plain-select" value={item.cardId ?? ''} aria-label="Its card" onChange={(e) => onChange({ cardId: e.target.value || null })}>
          <option value="">None</option>
          {ow.cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
    )}
    <label className="world-map__field">
      <span>Leads into</span>
      <select
        className="world-plain-select"
        value={makingCity ? (item.star ? NEW_SYSTEM : item.body ? NEW_PLANET : NEW_CITY) : (item.mapId ?? '')}
        disabled={makingCity}
        aria-label="The map it leads into"
        onChange={(e) => {
          const value = e.target.value;
          if (value !== NEW_CITY && value !== NEW_SYSTEM && value !== NEW_PLANET && value !== NEW_BUILDING) return onChange({ mapId: value || null });
          const named = (item.cardId && ow.byId.get(item.cardId)?.name) || item.name;
          setMakingCity(true);
          // A city of its own, generated, named after what's there; a star's own system, or a world's own painted map.
          const making =
            value === NEW_BUILDING
              ? newBuilding({ worldId: map.worldId, name: named || 'A building', choices: buildingFor(item.asset, ow.world.genre), by: me.id })
              : value === NEW_SYSTEM
              ? newSpaceMap({ worldId: map.worldId, name: named || 'A star system', kind: 'system', star: item.star ?? 'yellow', ...(named ? { starName: named } : {}), by: me.id })
              : value === NEW_PLANET
                ? newPaintedMap({ worldId: map.worldId, name: named || 'A world', size: 'planet', around: S.aroundForPlanet(item.asset), land: S.landForPlanet(item.asset) ? { seed: Math.floor(Math.random() * 999_999) + 1, ...S.landForPlanet(item.asset) } : null, by: me.id }).then((made) => (paintNext(made.id), made))
                : newCityMap({ worldId: map.worldId, name: named || 'A new city', choices: C.choicesForGenre(ow.world.genre), by: me.id }).then((made) => (cityNext(made.id), made));
          void making
            .then((made) => onChange({ mapId: made.id }))
            .finally(() => setMakingCity(false));
        }}
      >
        <option value="">No other map</option>
        {ow.canEdit && !item.star && !item.body && <option value={NEW_CITY}>{makingCity ? 'Making the city…' : 'A new city map…'}</option>}
        {ow.canEdit && !item.star && !item.body && <option value={NEW_BUILDING}>{makingCity ? 'Making the building…' : 'A new building (its floor plans)…'}</option>}
        {ow.canEdit && item.star && <option value={NEW_SYSTEM}>{makingCity ? 'Making the system…' : 'A new star system map…'}</option>}
        {ow.canEdit && (item.body || (item.asset && S.PLANET_LOOKS.some((l) => l.id === item.asset))) && <option value={NEW_PLANET}>{makingCity ? 'Making the map…' : 'A new painted map of this world…'}</option>}
        {ow.maps
          .filter((m) => m.id !== map.id)
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
      </select>
    </label>
    <LinkField url={item.url} onChange={(url) => onChange({ url })} />
    {map.layers.length > 1 && (
      <label className="world-map__field">
        <span>Layer</span>
        <select className="world-plain-select" value={item.layerId} aria-label="Layer" onChange={(e) => onChange({ layerId: e.target.value })}>
          {map.layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
    )}
  </>
  );
};

function patchLinks<T extends { layerId: string; cardId?: string; mapId?: string; url?: string }>(item: T, patch: { layerId?: string; cardId?: string | null; mapId?: string | null; url?: string | null }): T {
  const next = { ...item, ...(patch.layerId ? { layerId: patch.layerId } : {}) };
  if (patch.cardId !== undefined) {
    if (patch.cardId) next.cardId = patch.cardId;
    else delete next.cardId;
  }
  if (patch.mapId !== undefined) {
    if (patch.mapId) next.mapId = patch.mapId;
    else delete next.mapId;
  }
  if (patch.url !== undefined) {
    if (patch.url) next.url = patch.url;
    else delete next.url;
  }
  return next;
}

const Inspector: React.FC<{
  ow: OpenWorld;
  map: M.WorldMap;
  sel: NonNullable<Sel>;
  pin?: M.MapPin;
  region?: M.MapRegion;
  label?: M.MapLabel;
  corner?: { regionId: string; pointId: string; shared: boolean };
  commit: (c: (m: M.WorldMap) => M.WorldMap) => void;
  /** A new name's letter size: readable at the zoom it's given at. */
  labelSize: number;
  onClose: () => void;
  onRemove: () => void;
  onEnter: (mapId: string) => void;
  onSelect: (s: Sel) => void;
  onDrawPath: (labelId: string) => void;
}> = ({ ow, map, sel, pin, region, label, corner, commit, labelSize, onClose, onRemove, onEnter, onSelect, onDrawPath }) => {
  const setPin = (patch: (p: M.MapPin) => M.MapPin) => pin && commit((m) => ({ ...m, pins: m.pins.map((p) => (p.id === pin.id ? patch(p) : p)) }));
  const setRegion = (patch: (g: M.MapRegion) => M.MapRegion) => region && commit((m) => ({ ...m, regions: m.regions.map((g) => (g.id === region.id ? patch(g) : g)) }));
  const setLabel = (patch: (l: M.MapLabel) => M.MapLabel) => label && commit((m) => ({ ...m, labels: m.labels.map((l) => (l.id === label.id ? patch(l) : l)), lastStyle: patch(label).style }));
  const card = (pin?.cardId && ow.byId.get(pin.cardId)) || (region?.cardId && ow.byId.get(region.cardId)) || undefined;
  const title = pin ? 'Pin' : region ? 'Region' : label ? 'Label' : 'Corner';
  const tops = ow.world.types.filter((t) => !t.parentId);
  const area = region ? M.ringArea(M.ringOf(map, region)) : 0;

  const makeCardOf = async (name: string, typeId: string, link: (cardId: string) => void) => {
    const id = newId('card');
    await saveCard({ id, worldId: ow.world.id, name, typeId, html: typeOf(ow.world, typeId)?.template ?? '', aliases: [], values: {} });
    link(id);
    openBeside(id);
  };

  return (
    <div className="world-map__inspector hud-panel" role="group" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__inspector-head">
        <strong>{title}</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label={`Remove this ${title.toLowerCase()}`} title="Remove (Delete)" onClick={onRemove}>
          <Trash2 size={13} />
        </button>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>

      {pin && (
        <>
          {card ? (
            <button type="button" className="world-map__card" onClick={() => openBeside(card.id)}>
              <CardFace card={card} type={typeOf(ow.world, card.typeId)} size={28} />
              <span>
                <strong>{card.name}</strong>
                <span className="t-footnote">{typeOf(ow.world, card.typeId)?.name} · the pin shows its name</span>
              </span>
            </button>
          ) : (
            <>
              <TextRow label="Its name" value={pin.name ?? ''} placeholder={pin.mapId ? ow.mapsById.get(pin.mapId)?.name : 'A name on the map'} onChange={(name) => setPin((p) => ({ ...p, ...(name.trim() ? { name: name.trim() } : { name: undefined }) }))} autoFocus={!pin.name && !pin.mapId} />
              {pin.name && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<button type="button" className="btn-modern-secondary" />}>
                    <Wand2 size={13} /> Make it a card
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Make “{pin.name}” a…</DropdownMenuLabel>
                      {tops.map((t) => (
                        <DropdownMenuItem key={t.id} onClick={() => void makeCardOf(pin.name!, t.id, (cardId) => setPin((p) => ({ ...p, cardId, name: undefined })))}>
                          <TypeGlyph icon={t.icon} /> {t.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          )}
          {pin.mapId && (
            <button type="button" className="btn-modern-secondary" onClick={() => onEnter(pin.mapId!)}>
              <MapIcon size={13} /> Go into {ow.mapsById.get(pin.mapId)?.name ?? 'its map'}
            </button>
          )}
          <div className="world-map__field">
            <span>Size</span>
            <SegmentedControl ariaLabel="Pin size" size="small" value={pin.size} onChange={(size) => setPin((p) => ({ ...p, size }))} options={[{ value: 's', label: 'Small' }, { value: 'm', label: 'Medium' }, { value: 'l', label: 'Large' }]} />
          </div>
          {!card && (
            <div className="world-map__field world-map__field--wrap">
              <span>Icon</span>
              <div className="world-map__icons">
                {TYPE_ICONS.map((i) => (
                  <button key={i} type="button" className="world-map__icon" aria-pressed={(pin.icon ?? 'map-pin') === i} aria-label={i} onClick={() => setPin((p) => ({ ...p, icon: i }))}>
                    <TypeGlyph icon={i} size={13} />
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="world-map__field">
            <span>Colour</span>
            <div className="world-map__swatches" role="radiogroup" aria-label="Pin colour">
              <button type="button" role="radio" aria-checked={!pin.color} className="world-map__swatch world-map__swatch--auto" title={card ? 'Its type’s colour' : 'The usual colour'} aria-label="The usual colour" onClick={() => setPin((p) => ({ ...p, color: undefined }))} />
              {TYPE_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={pin.color === c} aria-label={c} className="world-map__swatch" style={{ background: TYPE_COLOR_VAR[c] }} onClick={() => setPin((p) => ({ ...p, color: c }))} />
              ))}
            </div>
          </div>
          {(map.sky?.kind === 'galaxy' || pin.star) && !pin.body && (
            <label className="world-map__field">
              <span>Star</span>
              <select className="world-plain-select" value={pin.star ?? ''} aria-label="Its star" onChange={(e) => setPin((p) => (e.target.value ? { ...p, star: e.target.value as S.StarKind } : (({ star: _s, ...rest }) => rest as M.MapPin)(p)))}>
                <option value="">Not a star system</option>
                {S.STAR_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {k.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {pin.body && <p className="t-footnote">It goes round on its orbit: its place, name and look are changed in System (above the map).</p>}
          <label className="world-map__field">
            <span>Shown as</span>
            <select className="world-plain-select" value={pin.asset ?? ''} aria-label="What the pin shows" onChange={(e) => setPin((p) => (e.target.value ? { ...p, asset: e.target.value } : (({ asset: _a, ...rest }) => rest as M.MapPin)(p)))}>
              <option value="">{card ? 'Its card’s face' : 'Its icon'}</option>
              {ASSET_GROUPS.filter((g) => g.id !== 'furniture' && (g.id !== 'own' || !!ow.world.assets?.length)).map((g) => (
                <optgroup key={g.id} label={g.name}>
                  {(g.id === 'own' ? (ow.world.assets ?? []).map((a) => ({ id: a.id, name: a.name, sets: undefined })) : MAP_ASSETS.filter((a) => a.group === g.id)).sort((a, b) => Number(!assetSuits(a, setOfGenre(ow.world.genre)) || !a.sets) - Number(!assetSuits(b, setOfGenre(ow.world.genre)) || !b.sets)).map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <LayerAndLinks ow={ow} map={map} item={pin} onChange={(patch) => setPin((p) => patchLinks(p, patch))} />
        </>
      )}

      {region && (
        <>
          <TextRow label="Its name on the map" value={region.label?.text ?? ''} placeholder="A name for this region" onChange={(text) => setRegion((g) => (text.trim() ? { ...g, label: { text: text.trim(), dx: g.label?.dx ?? 0, dy: g.label?.dy ?? 0, style: g.label?.style ?? { ...(map.lastStyle ?? M.DEFAULT_LABEL), size: labelSize } } } : (({ label: _l, ...rest }) => rest as M.MapRegion)(g)))} />
          {card ? (
            <button type="button" className="world-map__card" onClick={() => openBeside(card.id)}>
              <CardFace card={card} type={typeOf(ow.world, card.typeId)} size={28} />
              <span>
                <strong>{card.name}</strong>
                <span className="t-footnote">{typeOf(ow.world, card.typeId)?.name}</span>
              </span>
            </button>
          ) : (
            region.label?.text && (
              <DropdownMenu>
                <DropdownMenuTrigger render={<button type="button" className="btn-modern-secondary" />}>
                  <Wand2 size={13} /> Make it a card
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Make “{region.label.text}” a…</DropdownMenuLabel>
                    {tops.map((t) => (
                      <DropdownMenuItem key={t.id} onClick={() => void makeCardOf(region.label!.text, t.id, (cardId) => setRegion((g) => ({ ...g, cardId })))}>
                        <TypeGlyph icon={t.icon} /> {t.name}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )
          )}
          <RealmFields ow={ow} map={map} region={region} commit={commit} onSelect={onSelect} />
          {region.mapId && (
            <button type="button" className="btn-modern-secondary" onClick={() => onEnter(region.mapId!)}>
              <MapIcon size={13} /> Go into {ow.mapsById.get(region.mapId)?.name ?? 'its map'}
            </button>
          )}
          <p className="t-footnote" style={{ margin: 0 }}>
            {region.points.length} corners
            {M.sharedCorners(map, region.id).size ? `, ${M.sharedCorners(map, region.id).size} shared with neighbours` : ''}
            {M.areaInWords(area, map.scale) ? ` · about ${M.areaInWords(area, map.scale)}` : ''}. Drag a corner to move it (Shift drags it apart from its neighbours); double-click an edge to add one.
          </p>
          <div className="world-map__field">
            <span>Colour</span>
            <Swatches label="Region colour" value={region.fill} colours={M.REGION_COLORS} onPick={(fill) => setRegion((g) => ({ ...g, fill }))} />
          </div>
          <div className="world-map__field">
            <span>Fill</span>
            <SegmentedControl
              ariaLabel="Fill"
              size="small"
              value={region.pattern}
              onChange={(pattern) => setRegion((g) => ({ ...g, pattern }))}
              options={[
                { value: 'solid', label: 'Solid' },
                { value: 'lines', label: 'Lines' },
                { value: 'dots', label: 'Dots' },
                { value: 'cross', label: 'Cross' },
                { value: 'none', label: 'Edge' },
              ]}
            />
          </div>
          <NumberRow label="Strength" value={Math.round(region.opacity * 100)} min={0} max={100} slider onChange={(n) => setRegion((g) => ({ ...g, opacity: n / 100 }))} />
          {region.label && <LabelStyleFields style={region.label.style} onChange={(style) => setRegion((g) => ({ ...g, label: { ...g.label!, style } }))} />}
          <LayerAndLinks ow={ow} map={map} item={region} onChange={(patch) => setRegion((g) => patchLinks(g, patch))} />
          <div className="world-map__row">
            <button type="button" className="btn-modern-ghost" onClick={() => commit((m) => M.reorder(m, 'region', region.id, 'front'))}>
              <ArrowUpToLine size={13} /> To the front
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => commit((m) => M.reorder(m, 'region', region.id, 'back'))}>
              <ArrowDownToLine size={13} /> To the back
            </button>
          </div>
        </>
      )}

      {label && (
        <>
          <TextRow label="Words" value={label.text} onChange={(text) => text.trim() && setLabel((l) => ({ ...l, text: text.trim() }))} autoFocus={label.text === 'New label'} />
          <LabelStyleFields style={label.style} onChange={(style) => setLabel((l) => ({ ...l, style }))} />
          <LinkField url={label.url} onChange={(url) => setLabel((l) => { const { url: _u, ...rest } = l; return url ? { ...rest, url } : rest; })} />
          {!label.path && <NumberRow label="Bend" value={label.curve ?? 0} min={-100} max={100} slider onChange={(curve) => setLabel((l) => { const { curve: _c, ...rest } = l; return curve ? { ...rest, curve } : rest; })} />}
          <div className="world-map__row">
            <button type="button" className="btn-modern-ghost" onClick={() => onDrawPath(label.id)} title="Click along where the words should run">
              <Spline size={13} /> Draw the path it follows
            </button>
            {(label.path || label.curve) && (
              <button type="button" className="btn-modern-ghost" onClick={() => setLabel((l) => { const { curve: _c, path: _p, ...rest } = l; return rest; })}>
                Straight again
              </button>
            )}
          </div>
          {!!map.painted?.lines.length && (
            <label className="world-map__field">
              <span>Follow</span>
              <select
                className="world-plain-select"
                value=""
                aria-label="Follow a line painted on the map"
                onChange={(e) => {
                  const line = map.painted?.lines.find((x) => x.id === e.target.value);
                  if (!line || !map.painted) return;
                  const k = map.picture.width / (map.painted.cols * 4);
                  setLabel((l) => { const { curve: _c, ...rest } = l; return { ...rest, path: line.points.map(([x, y]) => ({ x: Math.round(x * k), y: Math.round(y * k) })) }; });
                }}
              >
                <option value="">A river or road painted here…</option>
                {map.painted.lines.map((x, i) => (
                  <option key={x.id} value={x.id}>
                    {x.kind === 'river' ? 'River' : x.kind === 'road' ? 'Road' : x.kind[0]!.toUpperCase() + x.kind.slice(1)} {i + 1}
                  </option>
                ))}
              </select>
            </label>
          )}
          {map.layers.length > 1 && (
            <label className="world-map__field">
              <span>Layer</span>
              <select className="world-plain-select" value={label.layerId} aria-label="Layer" onChange={(e) => setLabel((l) => ({ ...l, layerId: e.target.value }))}>
                {map.layers.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="world-map__row">
            <button type="button" className="btn-modern-ghost" onClick={() => commit((m) => M.reorder(m, 'label', label.id, 'front'))}>
              <ArrowUpToLine size={13} /> To the front
            </button>
            <button type="button" className="btn-modern-ghost" onClick={() => commit((m) => M.reorder(m, 'label', label.id, 'back'))}>
              <ArrowDownToLine size={13} /> To the back
            </button>
          </div>
        </>
      )}

      {corner && sel.kind === 'corner' && (
        <>
          <p className="t-footnote" style={{ margin: 0 }}>
            {corner.shared ? 'Shared with a neighbouring region: moving it moves both borders.' : 'A corner of this region only.'} Delete takes it away.
          </p>
          {corner.shared && (
            <button
              type="button"
              className="btn-modern-secondary"
              onClick={() => {
                const id = M.mapId('pt');
                commit((m) => M.detachPoint(m, corner.regionId, corner.pointId, undefined, id).map);
                onSelect({ kind: 'corner', regionId: corner.regionId, pointId: id });
              }}
            >
              <Unlink size={13} /> Give this region its own corner here
            </button>
          )}
          <button type="button" className="btn-modern-ghost" onClick={() => onSelect({ kind: 'region', id: corner.regionId })}>
            Back to the region
          </button>
        </>
      )}
    </div>
  );
};

// ---- Measuring --------------------------------------------------------------------------------------------------------

const MeasureCard: React.FC<{ map: M.WorldMap; ow: OpenWorld; route: M.XY[]; editable: boolean; speeds: TravelSpeed[]; onClear: () => void; onScale: (s: M.MapScale) => void }> = ({ map, route, editable, speeds, onClear, onScale }) => {
  const [real, setReal] = useState('');
  const [unit, setUnit] = useState<M.LengthUnit>(map.scale?.unit ?? (map.sky ? (map.sky.kind === 'system' ? 'au' : 'ly') : 'km'));
  const px = M.routeLength(route);
  const km = map.scale ? px * map.scale.kmPerPx : 0;
  return (
    <div className="world-map__measure hud-panel" role="status" onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__inspector-head">
        <strong>
          <Ruler size={13} /> {route.length < 2 ? 'Click along the way' : M.lengthInWords(px, map.scale)}
        </strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label="Clear the measurement" onClick={onClear}>
          <X size={13} />
        </button>
      </div>
      {route.length < 2 ? (
        <p className="t-footnote" style={{ margin: 0 }}>Click point by point; double-click or Enter to finish.</p>
      ) : map.scale ? (
        <ul className="world-map__travel">
          {speeds.map((s) => (
            <li key={s.id}>
              <span>{s.name}</span>
              <strong>{M.travelInWords(km, s.kmPerDay)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <p className="t-footnote" style={{ margin: 0 }}>This map has no scale yet, so lengths are in the picture’s pixels.</p>
      )}
      {editable && route.length >= 2 && (
        <form
          className="world-map__scaleform"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(real.replace(',', '.'));
            if (!(n > 0)) return;
            onScale(M.scaleFrom(px, n, unit));
            setReal('');
          }}
        >
          <span className="t-footnote">{map.scale ? 'Set the scale again: this is really' : 'Set the scale: this line is really'}</span>
          <input className="crm-input world-map__num" inputMode="decimal" aria-label="How long it really is" value={real} onChange={(e) => setReal(e.target.value)} placeholder="120" />
          <select className="world-plain-select" aria-label="Unit" value={unit} onChange={(e) => setUnit(e.target.value as M.LengthUnit)}>
            {M.LENGTH_UNITS.map((u) => (
              <option key={u.id} value={u.id}>
                {u.long.toLowerCase()}
              </option>
            ))}
          </select>
          <button type="submit" className="btn-modern-secondary" disabled={!(Number(real.replace(',', '.')) > 0)}>
            Set
          </button>
        </form>
      )}
    </div>
  );
};

// ---- Dialogs ----------------------------------------------------------------------------------------------------------

const RenameDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; name: string; onSave: (name: string) => void }> = ({ open, onOpenChange, name, onSave }) => {
  const [draft, setDraft] = useState(name);
  useEffect(() => {
    if (open) setDraft(name);
  }, [open, name]);
  return (
    <CrmDialog open={open} onOpenChange={onOpenChange} title="Rename the map" width={420} onSubmit={() => {
      if (!draft.trim()) return;
      onSave(draft.trim());
      onOpenChange(false);
    }} footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Rename" disabled={!draft.trim()} />}>
      <FormField label="Name" wide>
        <TextInput autoFocus value={draft} maxLength={M.MAP_LIMITS.name} onChange={(e) => setDraft(e.target.value)} />
      </FormField>
    </CrmDialog>
  );
};

/** A speed's amount in its own unit (km, AU or light-years a day), kept in km a day. */
const SpeedAmount: React.FC<{ speed: TravelSpeed; onChange: (s: TravelSpeed) => void }> = ({ speed, onChange }) => {
  const per = M.unitOf(speed.unit ?? 'km').km;
  const shown = (n: number) => String(Number((n / per).toPrecision(6)));
  const [draft, setDraft] = useState(shown(speed.kmPerDay));
  useEffect(() => setDraft(shown(speed.kmPerDay)), [speed.unit]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <input
        className="crm-input world-map__num"
        inputMode="decimal"
        aria-label={`${speed.name}: ${M.unitOf(speed.unit ?? 'km').name} a day`}
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value);
          onChange({ ...speed, kmPerDay: (Number(e.target.value.replace(',', '.')) || 0) * per });
        }}
      />
      <select className="world-plain-select" aria-label={`${speed.name}: in`} value={speed.unit ?? 'km'} onChange={(e) => {
        const unit = e.target.value as 'km' | 'au' | 'ly';
        onChange({ ...speed, ...(unit === 'km' ? { unit: undefined } : { unit }) });
      }}>
        <option value="km">km a day</option>
        <option value="au">AU a day</option>
        <option value="ly">light-years a day</option>
      </select>
    </>
  );
};

/** Kinds of map with a usual size, to set a picture's scale without measuring. */
/** A building's storeys: each one a step away, and one more above or below. */
const StoreyBar: React.FC<{ ow: OpenWorld; map: M.WorldMap; editable: boolean }> = ({ ow, map, editable }) => {
  const { me } = usePeople();
  const [busy, setBusy] = useState(false);
  const storeys = ow.maps.filter((m) => m.floor?.building === map.floor!.building).sort((a, b) => a.floor!.storey - b.floor!.storey);
  const add = async (where: 'up' | 'down') => {
    setBusy(true);
    try {
      const made = await addStorey(map, where, me.id);
      openMap(made.id);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="world-map__storeys glass" role="group" aria-label="The building’s storeys">
      {editable && (
        <button type="button" className="icon-btn" disabled={busy} aria-label="A storey above" title="Add a storey above" onClick={() => void add('up')}>
          <Plus size={12} />
        </button>
      )}
      {[...storeys].reverse().map((m) => (
        <button key={m.id} type="button" className="world-map__storey" aria-pressed={m.id === map.id} onClick={() => m.id !== map.id && openMap(m.id)}>
          {F.storeyName(m.floor!.storey)}
        </button>
      ))}
      {editable && (
        <button type="button" className="icon-btn" disabled={busy} aria-label="A storey below" title="Add a cellar or a storey below" onClick={() => void add('down')}>
          <Minus size={12} />
        </button>
      )}
    </div>
  );
};

/** What a region is in the map's politics, and what that brings. */
const RealmFields: React.FC<{ ow: OpenWorld; map: M.WorldMap; region: M.MapRegion; commit: (c: (m: M.WorldMap) => M.WorldMap) => void; onSelect: (s: Sel) => void }> = ({ ow, map, region, commit, onSelect }) => {
  const nameOf = (g: M.MapRegion) => (g.cardId ? ow.byId.get(g.cardId)?.name : undefined) ?? g.label?.text ?? 'An unnamed region';
  const pinName = (p: M.MapPin) => M.nameOf(p, (id) => ow.byId.get(id)?.name, (id) => ow.mapsById.get(id)?.name);
  const set = (patch: (g: M.MapRegion) => M.MapRegion) => commit((m) => ({ ...m, regions: m.regions.map((g) => (g.id === region.id ? patch(g) : g)) }));
  const level = region.realm?.level ?? '';
  const card = region.cardId ? ow.byId.get(region.cardId) : undefined;
  const ruler = N.rulerOf(card, card ? propertiesOf(ow.world.types, card.typeId) : [], (id) => ow.byId.get(id)?.name);
  const nations = map.regions.filter((g) => N.isNation(g) && g.id !== region.id);
  const nation = N.nationOfRegion(map, region.id);
  const neighbours = N.neighboursOf(map, region.id).map((id) => map.regions.find((g) => g.id === id)).filter((g): g is M.MapRegion => !!g);
  const ring = M.ringOf(map, region);
  const inside = map.pins.filter((p) => ring.length >= 3 && M.insideRing(p, ring));
  const elsewhere = map.pins.filter((p) => !inside.includes(p));
  const provinces = N.isNation(region) ? N.provincesOf(map, region.id) : [];
  const name = card?.name ?? region.label?.text;
  const usual = N.isNation(region) ? 'National' : 'Provincial';

  const choose = (next: '' | M.RealmLevel) =>
    set((g) => {
      if (!next) {
        const { realm: _r, ...rest } = g;
        return rest;
      }
      // A new nation gets its name across it, when it has a name and no label yet.
      const label = next === 'nation' && !g.label && name ? N.nameAcross(map, g, name) : g.label;
      return { ...g, realm: { level: next, ...(g.realm?.capital ? { capital: g.realm.capital } : {}) }, ...(label ? { label } : {}) };
    });
  const political = !!map.carto?.political;

  return (
    <>
      <div className="world-map__field">
        <span>What it is</span>
        <SegmentedControl
          ariaLabel="What this region is"
          size="small"
          value={level}
          onChange={choose}
          options={[
            { value: '', label: 'Region' },
            { value: 'nation', label: 'Nation' },
            { value: 'province', label: 'Province' },
          ]}
        />
      </div>
      {region.realm && (
        <>
          {N.isProvince(region) && (
            <label className="world-map__field">
              <span>In</span>
              <select
                className="world-plain-select"
                aria-label="The nation it’s in"
                value={region.realm.within ?? ''}
                onChange={(e) => set((g) => {
                  const { within: _w, ...realm } = g.realm!;
                  return { ...g, realm: e.target.value ? { ...realm, within: e.target.value } : realm };
                })}
              >
                <option value="">{`The nation round it${!region.realm.within && nation ? ` (${nameOf(nation)})` : nation ? '' : ' (none yet)'}`}</option>
                {nations.map((n) => (
                  <option key={n.id} value={n.id}>
                    {nameOf(n)}
                  </option>
                ))}
              </select>
            </label>
          )}
          {N.isNation(region) && (
            <label className="world-site__check" title="Its edges no other nation shares (an island’s shore) drawn as a line too">
              <input
                type="checkbox"
                checked={!!region.realm.coast}
                onChange={() => set((g) => {
                  const { coast: _c, ...realm } = g.realm!;
                  return { ...g, realm: g.realm!.coast ? realm : { ...realm, coast: true } };
                })}
              />{' '}
              Draw its coast as a line
            </label>
          )}
          <label className="world-map__field">
            <span>Capital</span>
            <select
              className="world-plain-select"
              aria-label="Its capital"
              value={region.realm.capital ?? ''}
              onChange={(e) => set((g) => {
                const { capital: _c, ...realm } = g.realm!;
                return { ...g, realm: e.target.value ? { ...realm, capital: e.target.value } : realm };
              })}
            >
              <option value="">{map.pins.length ? 'None' : 'None (put a pin on it first)'}</option>
              {inside.length > 0 && (
                <optgroup label="Inside it">
                  {inside.map((p) => (
                    <option key={p.id} value={p.id}>
                      {pinName(p)}
                    </option>
                  ))}
                </optgroup>
              )}
              {elsewhere.length > 0 && (
                <optgroup label="Elsewhere on the map">
                  {elsewhere.map((p) => (
                    <option key={p.id} value={p.id}>
                      {pinName(p)}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
          {N.isNation(region) && (
            <p className="t-footnote world-map__ruler" style={{ margin: 0 }}>
              {ruler ? (
                <>
                  <Crown size={12} aria-hidden="true" /> {ruler.label}: <strong>{ruler.value}</strong>
                </>
              ) : card ? (
                'Give its card a Ruler or Government field, and who rules it shows here.'
              ) : (
                'Link it to a card (a Group or a Place) and its ruler or government shows here.'
              )}
              {provinces.length ? ` · ${provinces.length} ${provinces.length === 1 ? 'province' : 'provinces'}` : ''}
            </p>
          )}
          <div className="world-map__row">
            <button type="button" className="btn-modern-ghost" disabled={!name} title={name ? 'A label along its length, sized to fit' : 'Give it a name first'} onClick={() => name && set((g) => ({ ...g, label: N.nameAcross(map, g, name) }))}>
              <Type size={13} /> Name across it
            </button>
            {N.isNation(region) && (
              <label className="world-site__check">
                <input type="checkbox" checked={political} onChange={() => commit((m) => {
                  const carto = { ...(m.carto ?? { style: 'plain' as const, frame: 'none' as const }) };
                  if (carto.political) delete carto.political;
                  else carto.political = { palette: 'atlas' };
                  return { ...m, carto };
                })} /> Political colours
              </label>
            )}
          </div>
          {neighbours.length > 0 ? (
            <div className="world-map__neighbours" role="group" aria-label="Its neighbours">
              <span className="t-footnote">Borders with its neighbours</span>
              {neighbours.map((g) => {
                const shared = N.politics(map).edges.size > 0 && [...N.politics(map).edges.values()].some((e) => e.regions.includes(g.id) && e.regions.includes(region.id));
                return (
                  <div key={g.id} className="world-map__neighbour">
                    <button type="button" className="world-map__neighbour-name" onClick={() => onSelect({ kind: 'region', id: g.id })} title="Select it">
                      <span className="world-map__swatch" style={{ background: N.regionsAsDrawn(map).find((x) => x.id === g.id)?.fill }} aria-hidden="true" />
                      {nameOf(g)}
                    </button>
                    {shared ? (
                      <select className="world-plain-select" aria-label={`The border with ${nameOf(g)}`} value={N.borderBetween(map, region.id, g.id) ?? ''} onChange={(e) => commit((m) => N.setBorder(m, region.id, g.id, (e.target.value || null) as M.BorderStyle | null))}>
                        <option value="">{`${usual} (as usual)`}</option>
                        {N.BORDER_STYLES.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="t-footnote" title="Their edges run side by side but don’t share corners, so no border line is drawn between them. Drag a corner onto the other’s to join them.">Not joined</span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="t-footnote" style={{ margin: 0 }}>
              No neighbours yet. Draw the next {N.isNation(region) ? 'nation' : 'province'} from this one’s corners and edges, and they share the border.
            </p>
          )}
        </>
      )}
    </>
  );
};

const SCALE_PRESETS = [
  { id: 'planet', name: 'A whole planet', says: 'km round (a world map, 360° across)', km: 40_075, unit: 'km' },
  { id: 'continent', name: 'A continent', says: 'across', km: 4000, unit: 'km' },
  { id: 'country', name: 'A country', says: 'across', km: 800, unit: 'km' },
  { id: 'region', name: 'A region', says: 'across', km: 250, unit: 'km' },
  { id: 'city', name: 'A city', says: 'across', km: 6, unit: 'km' },
  { id: 'building', name: 'A building’s floor plan', says: 'across', km: 0.04, unit: 'm' },
] as const;

const ScalePreset: React.FC<{ map: M.WorldMap; onScale: (s: M.MapScale) => void }> = ({ map, onScale }) => {
  const [kind, setKind] = useState<(typeof SCALE_PRESETS)[number]['id']>('country');
  const preset = SCALE_PRESETS.find((p) => p.id === kind)!;
  const [amount, setAmount] = useState(String(preset.unit === 'm' ? preset.km * 1000 : preset.km));
  const [unit, setUnit] = useState<'km' | 'mi' | 'm'>(preset.unit);
  const n = Number(amount.replace(/[ ,]/g, ''));
  return (
    <FormField label="Or say what it shows" wide hint="The whole picture's width is set to it: no measuring.">
      <div className="world-map__row">
        <select className="world-plain-select" aria-label="What the map shows" value={kind} onChange={(e) => {
          const p = SCALE_PRESETS.find((x) => x.id === e.target.value)!;
          setKind(p.id);
          setUnit(p.unit);
          setAmount(String(p.unit === 'm' ? p.km * 1000 : p.km));
        }}>
          {SCALE_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="t-footnote">about</span>
        <input className="crm-input world-map__num" inputMode="decimal" aria-label="How big it is" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <select className="world-plain-select" aria-label="In" value={unit} onChange={(e) => setUnit(e.target.value as 'km' | 'mi' | 'm')}>
          <option value="km">km</option>
          <option value="mi">miles</option>
          <option value="m">metres</option>
        </select>
        <span className="t-footnote">{preset.says.replace('km round', 'round')}</span>
        <button type="button" className="btn-modern-secondary" disabled={!(n > 0)} onClick={() => {
          const km = unit === 'mi' ? n * M.KM_PER_MILE : unit === 'm' ? n / 1000 : n;
          onScale({ kmPerPx: km / map.picture.width, unit: unit === 'mi' ? 'mi' : 'km' });
        }}>
          Set the scale
        </button>
      </div>
    </FormField>
  );
};

const ScaleDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld; map: M.WorldMap; editable: boolean; onScale: (s: M.MapScale | null) => void }> = ({ open, onOpenChange, ow, map, editable, onScale }) => {
  const [speeds, setSpeeds] = useState<TravelSpeed[]>(ow.speeds);
  const [unit, setUnit] = useState<M.LengthUnit>(map.scale?.unit ?? (map.sky ? (map.sky.kind === 'system' ? 'au' : 'ly') : 'km'));
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setSpeeds(ow.speeds);
      setUnit(map.scale?.unit ?? 'km');
      setProblem('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const across = map.scale ? M.lengthInWords(map.picture.width, { ...map.scale, unit }) : null;
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Scale and travel speeds"
      description="Measure (M) along something whose length you know, then say how long it really is. Travel speeds are this world’s, for every map in it."
      width={520}
      readOnly={!editable}
      onSubmit={async () => {
        try {
          if (map.scale && unit !== map.scale.unit) onScale({ ...map.scale, unit });
          const clean = speeds.filter((s) => s.name.trim() && s.kmPerDay > 0);
          if (JSON.stringify(clean) !== JSON.stringify(ow.speeds)) await saveWorld({ ...ow.world, travel: clean });
          onOpenChange(false);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={editable ? <DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" /> : <button type="button" className="btn-modern-secondary" onClick={() => onOpenChange(false)}>Close</button>}
    >
      <FormField label="This map" wide hint={across ? `The whole picture is about ${across} across.` : 'No scale yet: lengths show in the picture’s pixels until it’s set.'}>
        <div className="world-map__row">
          <SegmentedControl ariaLabel="Lengths in" size="small" value={unit} onChange={setUnit} options={M.LENGTH_UNITS.filter((u) => (map.sky ? true : !M.isSpaceUnit(u.id)) || u.id === unit).map((u) => ({ value: u.id, label: u.long }))} />
          {map.scale && editable && (
            <button type="button" className="btn-modern-ghost" onClick={() => onScale(null)}>
              Forget the scale
            </button>
          )}
        </div>
      </FormField>
      {editable && <ScalePreset map={map} onScale={(s) => { onScale(s); setUnit(s.unit); }} />}
      <FormField label="How far people get in a day’s travel" wide>
        <div className="world-map__speeds">
          {speeds.map((s, i) => (
            <div key={s.id} className="world-map__row">
              <input className="crm-input" aria-label="Way of travelling" value={s.name} maxLength={40} onChange={(e) => setSpeeds(speeds.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
              <SpeedAmount speed={s} onChange={(next) => setSpeeds(speeds.map((x, j) => (j === i ? next : x)))} />
              <button type="button" className="icon-btn" aria-label={`Remove ${s.name}`} onClick={() => setSpeeds(speeds.filter((_, j) => j !== i))}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
          {speeds.length < 12 && (
            <button type="button" className="btn-modern-ghost" onClick={() => setSpeeds([...speeds, { id: newId('speed'), name: '', kmPerDay: 40 }])}>
              <Plus size={13} /> Another way of travelling
            </button>
          )}
        </div>
      </FormField>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};

// ---- Routes ------------------------------------------------------------------------------------------------

/** Kinds of route, the world's genre's first and its own on top. */
const RouteKindSelect: React.FC<{ world: World; value: string; label: string; onChange: (id: string) => void }> = ({ world, value, label, onChange }) => {
  const groups = R.routeKindsFor(world.genre, world.routeKinds ?? []);
  const known = groups.some((g) => g.kinds.some((k) => k.id === value));
  return (
    <select className="world-plain-select" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value}>{R.routeKindOf(value, world.routeKinds ?? []).name}</option>}
      {groups.map((g) => (
        <optgroup key={g.set} label={g.name}>
          {g.kinds.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
};

const RouteInspector: React.FC<{ ow: OpenWorld; map: M.WorldMap; route: M.MapLane; bend: number | null; commit: (c: (m: M.WorldMap) => M.WorldMap) => void; onRemove: () => void; onClose: () => void; onKinds: () => void }> = ({ ow, map, route, bend, commit, onRemove, onClose, onKinds }) => {
  const own = ow.world.routeKinds ?? [];
  const kind = R.routeKindOf(route.kind, own);
  const pins = R.pinsById(map.pins);
  const pinName = (id: string) => {
    const p = map.pins.find((x) => x.id === id);
    return p ? M.nameOf(p, (c) => ow.byId.get(c)?.name, (m) => ow.mapsById.get(m)?.name) || 'A pin' : 'A pin';
  };
  const stops = R.routeStops(route, pins).filter((s) => s.pin);
  const px = R.lineLength(R.routeLine(route, pins, own, R.wrapWidth(map)));
  const km = map.scale ? px * map.scale.kmPerPx : null;
  const set = (patch: Partial<M.MapLane>) => commit((m) => ({ ...m, lanes: (m.lanes ?? []).map((l) => (l.id === route.id ? ({ ...l, ...patch } as M.MapLane) : l)) }));
  return (
    <div className="world-map__inspector hud-panel" role="group" aria-label="The route" onPointerDown={(e) => e.stopPropagation()}>
      <div className="world-map__inspector-head">
        <strong>{route.name || `${pinName(route.from)} – ${route.to ? pinName(route.to) : 'open country'}`}</strong>
        <span style={{ flex: 1 }} />
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={13} />
        </button>
      </div>
      <TextRow label="Its name" value={route.name ?? ''} placeholder="The Silk Road, Line 4…" onChange={(name) => set(name.trim() ? { name: name.trim() } : { name: undefined })} />
      <label className="world-map__field">
        <span>Kind</span>
        <RouteKindSelect world={ow.world} value={route.kind} label="Kind of route" onChange={(k) => set({ kind: k })} />
      </label>
      <label className="world-site__check">
        <input type="checkbox" checked={R.smoothOf(route, kind)} onChange={() => set({ smooth: !R.smoothOf(route, kind) })} /> A smooth curve
      </label>
      <p className="t-footnote">
        {[...stops.map((s) => pinName(s.pin!)), ...(route.to ? [] : ['open country'])].join(' → ')}
        {km !== null ? ` · ${M.lengthInWords(px, map.scale)}${kind.kmPerDay ? `, ${M.travelInWords(km, kind.kmPerDay)} by ${kind.name.toLowerCase()}` : ''}` : ''}
      </p>
      <p className="t-footnote">Double-click the route to bend it there; drag a bend to move it.</p>
      <div className="world-map__row">
        {bend !== null && (
          <button type="button" className="btn-modern-ghost" onClick={() => set({ via: (route.via ?? []).filter((_, i) => i !== bend) })}>
            Take the bend out
          </button>
        )}
        <button type="button" className="btn-modern-ghost" onClick={onKinds}>
          Your own kinds…
        </button>
      </div>
      <button type="button" className="btn-modern-ghost" onClick={onRemove}>
        <Trash2 size={13} /> Take it away
      </button>
    </div>
  );
};

/** The world's own kinds of route: a name, a colour, a line style, a width and how fast people go on it. */
const RouteKindsDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; world: World }> = ({ open, onOpenChange, world }) => {
  const [kinds, setKinds] = useState<R.RouteKind[]>(world.routeKinds ?? []);
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setKinds(world.routeKinds ?? []);
      setProblem('');
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = (i: number, patch: Partial<R.RouteKind>) => setKinds(kinds.map((k, j) => (j === i ? { ...k, ...patch } : k)));
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Your own kinds of route"
      description="Kinds of route for this world, beside LiferOS's: a canal, the King's post road, a smugglers' path. They're kept with the world, for every map in it."
      width={560}
      onSubmit={async () => {
        try {
          await saveWorld({ ...world, routeKinds: R.cleanRouteKinds(kinds.filter((k) => k.name.trim())) });
          onOpenChange(false);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Save" />}
    >
      <div className="world-routekinds">
        {kinds.map((k, i) => (
          <div key={k.id} className="world-routekinds__row">
            <input className="crm-input" aria-label="Its name" value={k.name} maxLength={40} placeholder="A canal" onChange={(e) => change(i, { name: e.target.value })} />
            <input type="color" aria-label={`${k.name || 'The kind'}: its colour`} value={k.color} onChange={(e) => change(i, { color: e.target.value })} />
            <select className="world-plain-select" aria-label={`${k.name || 'The kind'}: its line`} value={k.style} onChange={(e) => change(i, { style: e.target.value as R.RouteStyle })}>
              {R.ROUTE_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input type="range" min={30} max={300} value={Math.round(k.width * 100)} aria-label={`${k.name || 'The kind'}: how wide`} onChange={(e) => change(i, { width: Number(e.target.value) / 100 })} />
            <input className="crm-input world-map__num" inputMode="decimal" aria-label={`${k.name || 'The kind'}: km a day`} placeholder="km a day" value={k.kmPerDay ? String(k.kmPerDay) : ''} onChange={(e) => { const n = Number(e.target.value.replace(',', '.')); change(i, n > 0 ? { kmPerDay: n } : { kmPerDay: undefined }); }} />
            <button type="button" className="icon-btn" aria-label={`Take ${k.name || 'the kind'} away`} onClick={() => setKinds(kinds.filter((_, j) => j !== i))}>
              <Trash2 size={12} />
            </button>
          </div>
        ))}
        {kinds.length < 30 && (
          <button type="button" className="btn-modern-ghost" onClick={() => setKinds([...kinds, { id: R.ownKindId(), name: '', sets: ['old'], color: '#7a4fb5', style: 'solid', width: 1 }])}>
            <Plus size={13} /> A kind of your own
          </button>
        )}
        <p className="t-footnote">How fast is optional: a route of the kind times a journey that takes it. Without it, a journey goes at its own way of travelling.</p>
      </div>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
