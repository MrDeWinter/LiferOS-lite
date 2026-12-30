import { openMarketWorkspace, closeMarketWorkspace } from '../../../core/gods-eye-view/src/layers/markets/workspace.js';
import { DISPLAY_CURRENCIES, getDisplayCurrency, setDisplayCurrency } from '../../../core/gods-eye-view/src/layers/markets/currency.js';
import { activeRegion, dateLocale } from '../region';
import { closeStory, showStory, type Story } from './storyCard';
import { startMedia } from './media';
// The step names (shared with the connector's odin_show tool).
import { LIFEROS_STEP_ACTIONS, ODIN_STEP_ACTIONS } from '../connector/tools/odin.mjs';

/**
 * What agents (and Odin's voice) can do on the globe on top of Odin's own voice actions (gevActions.js:
 * fly_to_location, set_layer_visibility, annotate_map, fly_route, track_entity, control_scene…): every layer by
 * id with its filters (the intelligence layers too: world events, armed conflict, markets…), the market analysis
 * view in the person's currency, a story card with pictures and news, and scenes whose shots keep their marks and
 * story. `runSteps` does several in one go within a time budget (the connector answers The Business within 6 s);
 * odin_show (connector/odin.ts) is that for agents.
 */

type Args = Record<string, unknown>;
type Runner = (name: string, args: Record<string, unknown>) => Promise<unknown>;

interface LayerEntry {
  module?: { setFilters?: (f: Args) => Promise<unknown>; getFilters?: () => unknown };
  setFilters?: (f: Args) => Promise<unknown>;
  getFilters?: () => unknown;
}

interface Shot {
  id: string;
  title: string;
  holdSec?: number;
  story?: Story & { find?: string; days?: number };
  annotations?: Args[];
}

interface Scene {
  id: string;
  title: string;
  shots: Shot[];
  about?: { by?: string; madeAt?: string; summary?: string };
}

interface Director {
  _project: { scenes: Scene[] };
  _selectedSceneId: string | null;
  _selectedShotId: string | null;
  _createScene(title: string): void;
  _saveProject(): void;
  _renderSceneSelect(): void;
  _renderShotList(): void;
  captureShot(): void;
  listScenes(): { id: string; title: string; shots: number }[];
  findSceneByQuery(q: string): { id: string; title: string; shots: number } | null;
  startScene(id: string, options?: Args): Promise<{ started?: boolean; reason?: string }>;
  stopScene(reason?: string): void;
  getPlaybackStatus(): Args;
  subscribe(listener: (notification: Args) => void): () => void;
}

interface Mark {
  id?: string;
  ring?: [number, number][] | null;
  type: string;
  label?: string | null;
  color?: string;
  targetKey?: string;
  anchor?: { lon: number; lat: number };
  to?: { lon: number; lat: number } | null;
  path?: { lon: number; lat: number }[];
  mode?: string | null;
}

interface OdinHandle {
  dataManager?: { layers: Map<string, LayerEntry>; getAll(): { id: string; name?: string }[]; isEnabled?(id: string): boolean };
  sceneDirector?: Director;
  annotations?: { annotate(specs: Args[], opts?: Args): Promise<Args>; clear(): void; list(): Mark[]; onOutlineEvent?(listener: (event: { id?: string; status?: string }) => void): () => void };
  voiceCommands?: { runAction?: Runner };
}

export const odin = () => (window as unknown as { __godsEyeView?: OdinHandle }).__godsEyeView;

/**
 * Where the globe is looking now, as a centre and a radius in metres — for "find in my current view".
 * Uses the visible rectangle when the camera gives one (`computeViewRectangle`), else the camera's
 * ground point and height. Null when the globe isn't open. The radius is clamped to what a clue search
 * can ask for (100 m to 25 km); a wide, zoomed-out view therefore searches a 25 km patch of its middle.
 */
export function viewAroundNow(): { lat: number; lon: number; radiusM: number } | null {
  const DEG = 180 / Math.PI;
  const camera = (odin() as { viewer?: { camera?: { positionCartographic?: { latitude: number; longitude: number; height: number }; computeViewRectangle?: () => { west: number; south: number; east: number; north: number } | undefined } } } | undefined)?.viewer?.camera;
  if (!camera) return null;
  const metresBetween = (a: { lat: number; lon: number }, b: { lat: number; lon: number }) => {
    const rad = (d: number) => (d * Math.PI) / 180;
    const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon - a.lon) / 2) ** 2;
    return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  let lat: number;
  let lon: number;
  let radiusM: number;
  const rect = camera.computeViewRectangle?.();
  if (rect && [rect.west, rect.south, rect.east, rect.north].every(Number.isFinite)) {
    const south = rect.south * DEG;
    const north = rect.north * DEG;
    let west = rect.west * DEG;
    let east = rect.east * DEG;
    if (east < west) east += 360; // crosses the antimeridian
    lat = (south + north) / 2;
    lon = (((west + east) / 2 + 540) % 360) - 180;
    radiusM = metresBetween({ lat, lon }, { lat: north, lon: east > 180 ? east - 360 : east });
  } else {
    const carto = camera.positionCartographic;
    if (!carto) return null;
    lat = carto.latitude * DEG;
    lon = carto.longitude * DEG;
    // Camera height is a generous proxy for how much ground is on screen.
    radiusM = Math.max(500, carto.height * 0.6);
  }
  if (![lat, lon, radiusM].every(Number.isFinite)) return null;
  return { lat, lon, radiusM: Math.min(25_000, Math.max(100, Math.round(radiusM))) };
}

class StepRefused extends Error {}

const text = (v: unknown, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// ---- Marks drawn since the map was last cleared (a captured shot keeps them as asked) -------------------------

let drawn: Args[] = [];

/** The marks on the map as annotate_map specs: the ones asked for, else read back from what's drawn. */
function marksNow(): Args[] {
  if (drawn.length) return structuredClone(drawn);
  const list = odin()?.annotations?.list() ?? [];
  return list
    .map((m): Args | null => {
      const base = { label: m.label ?? undefined, ...(m.color && m.color !== 'primary' ? { color: m.color } : {}) };
      if (m.type === 'route' && m.path?.length) {
        const step = Math.max(1, Math.ceil(m.path.length / 11));
        const points = m.path.filter((_p, i) => i % step === 0 || i === m.path!.length - 1).slice(0, 12);
        return { type: 'route', ...base, ...(m.mode ? { mode: m.mode } : {}), points: points.map((p) => ({ latitude: p.lat, longitude: p.lon })) };
      }
      if (m.type === 'arrow' && m.anchor && m.to) return { type: 'arrow', ...base, latitude: m.anchor.lat, longitude: m.anchor.lon, toLatitude: m.to.lat, toLongitude: m.to.lon };
      if (m.type === 'area') return { type: 'area', ...base, ...(m.targetKey ? { target: m.targetKey } : {}), ...(m.anchor ? { latitude: m.anchor.lat, longitude: m.anchor.lon } : {}) };
      if (m.anchor) return { type: m.type, ...base, latitude: m.anchor.lat, longitude: m.anchor.lon };
      return null;
    })
    .filter((m): m is Args => Boolean(m));
}

// ---- Layers ------------------------------------------------------------------------------------------------

/** A layer on or off by id or everyday name, with its filters (world-events, armed-conflict). */
async function layer(step: Args, run: Runner) {
  const id = text(step.id ?? step.layer, 60);
  if (!id) throw new StepRefused('Which layer? id is empty.');
  const on = step.on !== false && step.enabled !== false;
  const switched = (await run('set_layer_visibility', { layerId: id, enabled: on })) as { ok?: boolean; layerId?: string; label?: string; error?: string };
  if (switched?.ok === false) throw new StepRefused(switched.error || `The ${id} layer didn’t switch ${on ? 'on' : 'off'}.`);
  const layerId = switched?.layerId ?? id;
  const filters = step.filters && typeof step.filters === 'object' ? (step.filters as Args) : null;
  if (!on || !filters) return { ok: true, layer: layerId, label: switched?.label, on };
  const entry = odin()?.dataManager?.layers.get(layerId);
  const target = entry?.module?.setFilters ? entry.module : entry;
  if (typeof target?.setFilters !== 'function') return { ok: true, layer: layerId, on, note: 'This layer has no filters; it shows everything it has.' };
  return { ok: true, layer: layerId, label: switched?.label, on, filters: await target.setFilters.call(target, filters) };
}

// ---- Markets -----------------------------------------------------------------------------------------------

/** The person's currency for market prices, or the one asked for (when Odin can show it). */
function marketCurrency(asked: unknown): string {
  const wanted = (text(asked, 8) || activeRegion().currency || '').toUpperCase();
  if (wanted === 'AS TRADED' || wanted === 'NONE') return '';
  return (DISPLAY_CURRENCIES as { id: string }[]).some((c) => c.id === wanted) ? wanted : getDisplayCurrency();
}

async function market(step: Args) {
  let symbol = text(step.symbol, 24).toUpperCase();
  let name = text(step.name, 120);
  const query = text(step.query, 120);
  if (!symbol && query) {
    const found = (await fetch(`/api/intel/markets/search?q=${encodeURIComponent(query)}`).then((r) => (r.ok ? r.json() : null))) as { results?: { symbol: string; name?: string }[] } | null;
    const first = found?.results?.[0];
    if (!first) throw new StepRefused(`Nothing called “${query}” in the markets.`);
    symbol = first.symbol;
    name ||= first.name ?? '';
  }
  const currency = marketCurrency(step.currency);
  setDisplayCurrency(currency);
  // Its JavaScript default (item = null) reads as "only null" to TypeScript.
  const open = openMarketWorkspace as (item?: { symbol: string; name: string } | null) => Promise<void>;
  void open(symbol ? { symbol, name: name || symbol } : null);
  return { ok: true, opened: 'market analysis', ...(symbol ? { symbol, name: name || symbol } : {}), pricesIn: getDisplayCurrency() || 'as traded' };
}

// ---- The story card ----------------------------------------------------------------------------------------

type Media = ReturnType<typeof startMedia>;
/** Pictures and news being found for a story step (started when its call began, so they come in alongside it). */
const finding = new WeakMap<Args, Media>();

const within = <T>(promise: Promise<T>, ms: number) => Promise.race([promise.then((value) => ({ value })), new Promise<null>((r) => window.setTimeout(() => r(null), Math.max(0, ms)))]);

/**
 * A story card; `find` fills in pictures and news about it (`days` back) when none are given. What comes in after
 * the step has to answer is added to the card when it lands.
 */
async function story(step: Args, msLeft: number) {
  const given = step as Story & { find?: string; days?: number };
  const card: Story = { title: text(given.title, 140), text: text(given.text, 1600), images: Array.isArray(given.images) ? given.images : [], news: Array.isArray(given.news) ? given.news : [], step: text(given.step, 40) || undefined };
  const find = text(given.find, 160);
  const notes: string[] = [];
  currentStory = card;
  if (find && (!card.images!.length || !card.news!.length)) {
    const media = finding.get(step) ?? startMedia(find, Number(given.days) || 3);
    const wait = Math.max(800, msLeft - 400);
    const [images, news] = await Promise.all([card.images!.length ? null : within(media.images, wait), card.news!.length ? null : within(media.news, wait)]);
    if (!card.images!.length) {
      if (images) card.images = images.value;
      else {
        notes.push('Pictures are still coming; they’ll appear on the card.');
        void media.images.then((found) => {
          if (found.length && currentStory === card) {
            card.images = found;
            showStory(card, dateLocale());
          }
        });
      }
    }
    if (!card.news!.length) {
      if (news && typeof news.value === 'string') notes.push(news.value);
      else if (news) card.news = news.value as Story['news'];
      else {
        notes.push('News is still coming; it’ll appear on the card.');
        void media.news.then((found) => {
          if (Array.isArray(found) && found.length && currentStory === card) {
            card.news = found;
            showStory(card, dateLocale());
          }
        });
      }
    }
  }
  if (currentStory !== card) return { ok: true, story: card.title, note: 'Another story replaced this one.' };
  const shown = showStory(card, dateLocale());
  return { ok: true, story: card.title, pictures: shown.images, news: shown.news, ...(notes.length ? { note: notes.join(' ') } : {}) };
}

let currentStory: Story | null = null;

// ---- Scenes ------------------------------------------------------------------------------------------------

function director(): Director {
  const d = odin()?.sceneDirector;
  if (!d) throw new StepRefused('Odin’s scenes aren’t ready yet.');
  return d;
}

function sceneByTitle(d: Director, title: string): Scene | undefined {
  const found = d.findSceneByQuery(title);
  return found ? d._project.scenes.find((s) => s.id === found.id) : undefined;
}

/** A story as it's kept in a scene: text that isn't empty, within bounds, web addresses only (scene documents check it). */
function keptStory(given: unknown): Shot['story'] | undefined {
  if (!given || typeof given !== 'object') return undefined;
  const g = given as Args;
  const t = (v: unknown, max: number) => text(v, max) || undefined;
  const url = (v: unknown) => {
    const s = text(v, 2048);
    return /^https?:\/\//i.test(s) ? s : undefined;
  };
  const drop = <T extends Args>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
  const images = (Array.isArray(g.images) ? (g.images as Args[]) : [])
    .map((i) => drop({ url: url(i?.url), caption: t(i?.caption, 400), credit: t(i?.credit, 400), page: url(i?.page) }))
    .filter((i) => i.url)
    .slice(0, 12);
  const news = (Array.isArray(g.news) ? (g.news as Args[]) : [])
    .map((n) => drop({ title: t(n?.title, 400), url: url(n?.url), source: t(n?.source, 200), date: t(n?.date, 40), image: url(n?.image) }))
    .filter((n) => n.title && n.url)
    .slice(0, 12);
  const days = Number(g.days);
  const story = drop({
    title: t(g.title, 400),
    text: t(g.text, 4096),
    find: t(g.find, 400),
    ...(Number.isFinite(days) && days >= 1 && days <= 30 ? { days: Math.round(days) } : {}),
    ...(images.length ? { images } : {}),
    ...(news.length ? { news } : {}),
  }) as Shot['story'];
  return story && Object.keys(story).length ? story : undefined;
}

/** How long a shot holds: long enough to read (or hear) its story. */
function holdFor(story: Story | undefined, asked: unknown): number {
  const n = Number(asked);
  if (Number.isFinite(n) && n > 0) return Math.min(120, n);
  const words = (story?.text ?? '').split(/\s+/).filter(Boolean).length;
  return words ? Math.min(60, Math.max(6, Math.round(words / 2.6) + 2)) : 5;
}

/**
 * The view as it is now (camera, layers, look), with the marks on the map and a story, as the next shot of a scene
 * (made when it doesn't exist yet). So a scene is built by showing each part and capturing it.
 */
type Point3 = { x: number; y: number; z: number };
const cameraNow = () => (odin() as { viewer?: { camera?: { positionWC?: Point3 } } } | undefined)?.viewer?.camera;

/** Where the camera was when a step asked it to move: it may only start moving a moment later (Odin looks the place up first). */
let movingFrom: { at: number; from: Point3 } | null = null;
const CAMERA_STEPS = ['fly_to_location', 'zoom_to_globe', 'adjust_camera_zoom', 'move_camera', 'fly_route', 'select_nearest_aircraft', 'track_entity', 'frame_overhead'];

/**
 * Waits until the camera has stopped moving, at most `maxMs`: after a step asked it to move, first until it has
 * started (or 2.5 s), so "fly to Madrid, capture" never captures the place it left.
 */
async function cameraAtRest(maxMs = 4000) {
  const camera = cameraNow();
  if (!camera?.positionWC) return;
  const end = performance.now() + maxMs;
  const asked = movingFrom;
  if (asked && performance.now() - asked.at < 2500) {
    while (performance.now() < Math.min(end, asked.at + 2500)) {
      const p = camera.positionWC;
      if (Math.hypot(p.x - asked.from.x, p.y - asked.from.y, p.z - asked.from.z) > 1) break;
      await new Promise((r) => window.setTimeout(r, 100));
    }
  }
  if (movingFrom === asked) movingFrom = null;
  let last = { ...camera.positionWC };
  let still = 0;
  while (performance.now() < end) {
    await new Promise((r) => window.setTimeout(r, 120));
    const now = camera.positionWC;
    const moved = Math.hypot(now.x - last.x, now.y - last.y, now.z - last.z);
    still = moved < 0.5 ? still + 120 : 0;
    if (still >= 360) return;
    last = { ...now };
  }
}

/** Keeps a captured camera within what a scene document takes (a mid-flight reading once wasn't, and nothing saved). */
function cameraInBounds(camera: Args | undefined) {
  if (!camera || 'anchorId' in camera) return;
  const clamp = (key: string, lo: number, hi: number, fallback: number) => {
    const n = Number(camera[key]);
    camera[key] = Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
  };
  clamp('lat', -90, 90, 0);
  clamp('lon', -180, 180, 0);
  clamp('alt', -11000, 9e8, 800);
  for (const key of ['heading', 'roll']) {
    const n = Number(camera[key]);
    camera[key] = Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
  }
  clamp('pitch', -90, 90, -35);
}

/** Whether the scenes as they are now can be saved (Odin's own document check). */
async function savable(d: Director): Promise<string | null> {
  try {
    const { parseSceneDocument } = await import('../../../core/gods-eye-view/src/director/document.js');
    parseSceneDocument(JSON.stringify(d._project));
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function sceneCapture(step: Args, by: string) {
  // A shot is the view where the camera ends up, not somewhere along the way there.
  await cameraAtRest();
  const d = director();
  const title = text(step.scene, 80);
  if (!title) throw new StepRefused('Which scene? scene (its title) is empty.');
  let scene = sceneByTitle(d, title);
  if (!scene || scene.title.toLowerCase() !== title.toLowerCase()) {
    d._createScene(title);
    scene = d._project.scenes[d._project.scenes.length - 1]!;
    scene.about = { by: text(by, 400) || 'an agent', madeAt: new Date().toISOString(), ...(text(step.summary, 300) ? { summary: text(step.summary, 300) } : {}) };
  }
  d._selectedSceneId = scene.id;
  const before = scene.shots.length;
  d.captureShot();
  const shot = scene.shots[scene.shots.length - 1];
  if (!shot || scene.shots.length === before) throw new StepRefused('The view couldn’t be captured (the camera isn’t ready).');
  const shotStory = keptStory(step.story);
  if (text(step.shot, 80)) shot.title = text(step.shot, 80);
  if (shotStory) shot.story = shotStory;
  const marks = Array.isArray(step.annotations) ? (step.annotations as Args[]) : marksNow();
  if (marks.length) shot.annotations = marks;
  shot.holdSec = holdFor(shotStory, step.holdSec);
  cameraInBounds((shot as unknown as { camera?: Args }).camera);
  const problem = await savable(d);
  if (problem) {
    // Never leave the scenes unsavable: the shot goes, and the agent is told why.
    scene.shots.pop();
    d._saveProject();
    d._renderShotList();
    throw new StepRefused(`The shot couldn’t be kept (${problem}).`);
  }
  d._saveProject();
  d._renderSceneSelect();
  d._renderShotList();
  return { ok: true, scene: scene.title, shot: shot.title, shots: scene.shots.length, marks: marks.length, holds: `${shot.holdSec} s` };
}

async function scenePlay(step: Args) {
  const d = director();
  const found = d.findSceneByQuery(text(step.scene, 80));
  if (!found) throw new StepRefused(`No scene called “${text(step.scene, 80)}”. scene_list lists them.`);
  if ((d.getPlaybackStatus() as { running?: boolean }).running) d.stopScene('Another scene');
  const started = d.startScene(found.id, { single: true });
  // It plays on by itself; the first shot's answer is enough.
  const first = await Promise.race([started, new Promise<null>((r) => window.setTimeout(() => r(null), 1500))]);
  if (first && first.started === false) throw new StepRefused(`The scene didn’t start (${first.reason}).`);
  return { ok: true, playing: found.title, shots: found.shots };
}

function sceneDelete(step: Args) {
  const d = director();
  const scene = sceneByTitle(d, text(step.scene, 80));
  if (!scene) throw new StepRefused(`No scene called “${text(step.scene, 80)}”.`);
  d._project.scenes = d._project.scenes.filter((s) => s.id !== scene.id);
  if (d._selectedSceneId === scene.id) {
    d._selectedSceneId = d._project.scenes[0]?.id ?? null;
    d._selectedShotId = null;
  }
  d._saveProject();
  d._renderSceneSelect();
  d._renderShotList();
  return { ok: true, deleted: scene.title };
}

function sceneList() {
  const d = director();
  return {
    ok: true,
    scenes: d._project.scenes.map((s) => ({ title: s.title, shots: s.shots.length, ...(s.about?.by ? { by: s.about.by } : {}), ...(s.about?.summary ? { about: s.about.summary } : {}), withStory: s.shots.filter((x) => x.story).length })),
    playing: (d.getPlaybackStatus() as { running?: boolean }).running ?? false,
  };
}

/**
 * While a scene plays (or a shot is loaded from the Scenes panel), each shot that has marks or a story shows them;
 * in a scene an agent made, a shot without them clears what the last one showed.
 */
export function attachScenePlayback(onNarrate?: (text: string) => void): () => void {
  const d = odin()?.sceneDirector;
  if (!d) return () => undefined;
  const shotOf = (sceneId: unknown, shotId: unknown) => {
    const scene = d._project.scenes.find((s) => s.id === sceneId);
    const index = scene?.shots.findIndex((s) => s.id === shotId) ?? -1;
    return scene && index >= 0 ? { scene, shot: scene.shots[index]!, index } : null;
  };
  const present = async (found: ReturnType<typeof shotOf>) => {
    if (!found) return;
    const { scene, shot, index } = found;
    const agents = Boolean(scene.about?.by);
    const marks = odin()?.annotations;
    if (shot.annotations?.length) {
      drawn = structuredClone(shot.annotations);
      await marks?.annotate(shot.annotations, { clearPrevious: true }).catch(() => undefined);
    } else if (agents) {
      marks?.clear();
      drawn = [];
    }
    if (shot.story) {
      const step = scene.shots.length > 1 ? `${scene.title} · ${index + 1} of ${scene.shots.length}` : scene.title;
      const card = { ...shot.story, step };
      if (shot.story.find && !shot.story.images?.length && !shot.story.news?.length) void story({ ...card }, 5000);
      else {
        currentStory = card;
        showStory(card, dateLocale());
      }
      if (shot.story.text) onNarrate?.(shot.story.text);
    } else if (agents) closeStory();
  };
  // The channel delivers { state, change, … }; only changes matter here.
  return d.subscribe((notification) => {
    const change = (notification as { change?: Args | null }).change;
    if (!change) return;
    if (change.type === 'run-event' && change.event === 'shot_start') {
      const detail = change.detail as { sceneId?: string; shotId?: string } | null;
      void present(shotOf(detail?.sceneId, detail?.shotId));
    } else if (change.type === 'shot-loaded') {
      void present(shotOf(change.sceneId, (change.shot as Shot | undefined)?.id));
    }
  });
}

// ---- Several in one go -------------------------------------------------------------------------------------

export interface StepResult {
  do: string;
  ok: boolean;
  result?: unknown;
  error?: string;
  /** Still running when the call had to answer; it carries on by itself. */
  stillRunning?: boolean;
}

/** A place's point, through Odin's geocoder (Google with the server's key, else OpenStreetMap); null if not found. */
async function pointOf(place: string): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const response = await fetch(`/api/geocode?q=${encodeURIComponent(place)}`, { signal: AbortSignal.timeout(4000) });
    const got = (await response.json()) as { results?: { geometry?: { location?: { lat: number; lng: number } } }[] };
    const at = got.results?.[0]?.geometry?.location;
    return at && Number.isFinite(at.lat) && Number.isFinite(at.lng) ? { latitude: at.lat, longitude: at.lng } : null;
  } catch {
    return null;
  }
}

/**
 * Pins, labels, highlights and arrows given by place name get their points from the geocoder first: Odin's own
 * resolver leans on a free place search that sometimes doesn't answer, and the mark then silently wasn't drawn.
 * Areas keep their name (Odin traces the real outline from it); routes keep theirs (the router reads names).
 */
export async function withPoints(marks: Args[]): Promise<Args[]> {
  return Promise.all(
    marks.map(async (mark) => {
      if (!mark || typeof mark !== 'object') return mark;
      const out = { ...mark };
      const type = String(mark.type ?? 'pin');
      if (['pin', 'label', 'highlight', 'arrow'].includes(type) && typeof mark.target === 'string' && !Number.isFinite(Number(mark.latitude))) {
        const at = await pointOf(mark.target);
        if (at) Object.assign(out, at, { label: mark.label ?? mark.target });
      }
      if (type === 'arrow' && typeof mark.toTarget === 'string' && !Number.isFinite(Number(mark.toLatitude))) {
        const to = await pointOf(mark.toTarget);
        if (to) Object.assign(out, { toLatitude: to.latitude, toLongitude: to.longitude });
      }
      // The point wins once found; keeping the name too would let the resolver look it up again.
      if (Number.isFinite(Number(out.latitude)) && type !== 'area') delete out.target;
      if (Number.isFinite(Number(out.toLatitude))) delete out.toTarget;
      return out;
    }),
  );
}

/**
 * An area's outline is traced after its marker is drawn; waits for those (at most `ms`) and says how each came
 * out, so the agent says what's on the map: an outline and how big it is, only a marker, or still being traced.
 */
async function outlinesOf(ids: string[], ms: number): Promise<{ label: string; outline: string }[]> {
  const engine = odin()?.annotations;
  if (!engine || !ids.length) return [];
  const settled = new Map<string, string>();
  const stop = engine.onOutlineEvent?.((event) => {
    if (event.id && ids.includes(event.id) && event.status) settled.set(event.id, event.status);
  });
  const end = performance.now() + Math.max(0, ms);
  while (performance.now() < end && settled.size < ids.length) await new Promise((r) => window.setTimeout(r, 150));
  stop?.();
  const marks = engine.list();
  return ids.map((id) => {
    const mark = marks.find((m) => m.id === id);
    const label = String(mark?.label ?? id);
    const ring = mark?.ring;
    if (ring && ring.length >= 3) {
      const lons = ring.map((p) => p[0]);
      const lats = ring.map((p) => p[1]);
      const w = (Math.max(...lons) - Math.min(...lons)) * 111_320 * Math.cos((lats[0]! * Math.PI) / 180);
      const h = (Math.max(...lats) - Math.min(...lats)) * 111_320;
      const size = (m: number) => (m >= 2000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);
      return { label, outline: `traced, about ${size(w)} by ${size(h)}` };
    }
    const status = settled.get(id);
    return { label, outline: status === 'failed' || status === 'resolved' ? 'no outline found: only a marker is on the map' : 'still being traced (it will appear if found)' };
  });
}

/** One step: LiferOS's own, or one of Odin's actions (its arguments are the step's other fields). */
async function runStep(step: Args, run: Runner, msLeft: number, by: string): Promise<unknown> {
  const { do: name, ...args } = step;
  switch (name) {
    case 'layer':
      return layer(args, run);
    case 'market':
      return market(args);
    case 'close_market':
      closeMarketWorkspace();
      return { ok: true };
    case 'story':
      // The step itself: its pictures and news may already be on the way (runSteps started them).
      return story(step, msLeft);
    case 'close_story':
      currentStory = null;
      return { ok: true, closed: closeStory() };
    case 'scene_capture':
      return sceneCapture(args, by);
    case 'scene_play':
      return scenePlay(args);
    case 'scene_next':
      return run('control_scene', { action: 'next' });
    case 'scene_stop':
      return run('control_scene', { action: 'stop' });
    case 'scene_list':
      return sceneList();
    case 'scene_delete':
      return sceneDelete(args);
    case 'clear_all':
      odin()?.annotations?.clear();
      drawn = [];
      currentStory = null;
      closeStory();
      closeMarketWorkspace();
      return { ok: true, cleared: 'marks, story and market view' };
    default: {
      if (!ODIN_STEP_ACTIONS.includes(String(name))) throw new StepRefused(`Unknown step “${String(name)}”. Steps: ${[...LIFEROS_STEP_ACTIONS, ...ODIN_STEP_ACTIONS].join(', ')}.`);
      // The globe flies on by itself; waiting for arrival would use the call's time.
      let given: Args = name === 'fly_to_location' ? { ...args, waitForArrival: false } : args;
      const cam = cameraNow()?.positionWC;
      if (CAMERA_STEPS.includes(String(name)) && cam) movingFrom = { at: performance.now(), from: { ...cam } };
      if (name === 'annotate_map' && Array.isArray(args.annotations)) {
        given = { ...args, annotations: await withPoints(args.annotations as Args[]) };
        // Marks after a flight in the same call wait for it to land (see cameraAtRest).
        await cameraAtRest(3500);
      }
      let result = await run(String(name), given);
      if (name === 'annotate_map' && Array.isArray(given.annotations)) {
        if (args.clearPrevious) drawn = [];
        drawn.push(...(given.annotations as Args[]));
        // Odin's action answers `items`; the engine itself `results`.
        const answered = result as { items?: { id?: string; outlinePending?: boolean }[]; results?: { id?: string; outlinePending?: boolean }[] } | null;
        const tracing = (answered?.items ?? answered?.results ?? []).filter((r) => r.outlinePending && r.id).map((r) => r.id!);
        if (tracing.length) result = { ...(result as Args), outlines: await outlinesOf(tracing, Math.min(4000, msLeft - 300)) };
      }
      if (name === 'clear_annotations') drawn = [];
      return result;
    }
  }
}

/**
 * Runs steps in order within `budgetMs`: a step still going when time is up carries on by itself (the camera
 * flies on, news lands on the card) and the next starts. Each step says what happened.
 */
export async function runSteps(steps: Args[], { budgetMs = 4500, by = 'an agent' }: { budgetMs?: number; by?: string } = {}): Promise<StepResult[]> {
  const run = odin()?.voiceCommands?.runAction;
  if (!run) throw new Error('Odin isn’t open');
  const started = performance.now();
  // Pictures and news for story steps are found alongside the other steps, not after them.
  for (const step of steps) {
    const find = step.do === 'story' ? text(step.find, 160) : '';
    if (find) finding.set(step, startMedia(find, Number(step.days) || 3));
  }
  // Every step runs in order, even after the call has had to answer: "fly to A, capture A, fly to B…" must never
  // capture B's view as A. The answer is how far they got by the budget; the rest carry on, in order.
  const results: StepResult[] = steps.map((step) => ({ do: String(step.do ?? ''), ok: true, stillRunning: true }));
  const all = (async () => {
    for (const [i, step] of steps.entries()) {
      const name = String(step.do ?? '');
      const msLeft = Math.max(800, budgetMs - (performance.now() - started));
      try {
        const result = await runStep(step, run, msLeft, by);
        const r = result as { ok?: boolean; error?: string } | null;
        results[i] = r && r.ok === false ? { do: name, ok: false, error: r.error ?? 'It didn’t work.', result: r } : { do: name, ok: true, result };
      } catch (error) {
        results[i] = { do: name, ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    }
  })();
  await Promise.race([all, new Promise((r) => window.setTimeout(r, budgetMs))]);
  return results.map((r) => ({ ...r }));
}

/** Markets show prices in the person's currency until they pick another in the market view. */
export function marketsInPersonsCurrency() {
  try {
    if (localStorage.getItem('liferos.markets.currency.v1') !== null) return;
  } catch {
    return;
  }
  const currency = (activeRegion().currency || '').toUpperCase();
  if ((DISPLAY_CURRENCIES as { id: string }[]).some((c) => c.id === currency)) setDisplayCurrency(currency);
}
