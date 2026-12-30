import type { PersonId } from '../../types/crm';
import * as K from '../worlds/canvas';
import { mapId } from '../worlds/maps';
import { canEditWorld, TYPE_COLORS, type TypeColor, type World } from '../worlds/model';
import { htmlToText } from '../worlds/names';
import { canvasById, canvasesOf, cardById, cardsOf, changeCanvas, mapById, mapsOf, saveCanvas, storiesOf, storyById, timelineById, timelinesOf, treeById, treesOf, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Worlds' canvases for AI apps (area `worlds`, part `canvas`; tools in tools/worlds.mjs): reading a board as frames
 * and what's in them, adding notes, texts, frames and the world's own cards, maps, timelines, trees and stories, and
 * joining things with arrows, through the same rules as the person's board (canvas.ts) and saved from what's stored
 * at that moment. Agents don't draw or add pictures (they don't see them), and canvases are deleted only by the person.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const CANVAS_TOOLS = new Set(['worlds_list_canvases', 'worlds_get_canvas', 'worlds_create_canvas', 'worlds_add_to_canvas', 'worlds_connect_on_canvas', 'worlds_change_canvas_item', 'worlds_remove_canvas_item']);

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}
function worldOf(id: unknown): World {
  ready();
  const w = worldById(clean(id, 80));
  if (!w) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  return w;
}
function mustEdit(world: World, personId: PersonId): void {
  if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so it can’t be changed.`);
}
function canvasOf(id: unknown): { canvas: K.WorldCanvas; world: World } {
  ready();
  const canvas = canvasById(clean(id, 80));
  if (!canvas) throw new Refused('There’s no canvas with that id here. worlds_list_canvases lists them.');
  const world = worldById(canvas.worldId);
  if (!world) throw new Refused('That canvas’s world isn’t here any more.');
  return { canvas, world };
}

const lower = (s: string) => s.trim().toLowerCase();

/** What an embed stands for, by name. */
function embedName(o: K.CanvasEmbed): string {
  if (o.of === 'graph') return 'the world graph';
  const ref = o.refId ?? '';
  const name = o.of === 'card' ? cardById(ref)?.name : o.of === 'map' ? mapById(ref)?.name : o.of === 'timeline' ? timelineById(ref)?.name : o.of === 'tree' ? treeById(ref)?.name : storyById(ref)?.name;
  return name ?? `a ${o.of} that isn’t in the world any more`;
}

/** A thing on the board in words: what it says, or what it is. */
function said(o: K.CanvasObject): string {
  switch (o.kind) {
    case 'note':
    case 'shape':
      return o.text;
    case 'text':
      return htmlToText(o.html);
    case 'frame':
      return o.title;
    case 'embed':
      return embedName(o);
    case 'image':
      return 'a picture';
    case 'stroke':
      return o.tool === 'highlighter' ? 'a highlight' : 'a drawing';
    default:
      return o.label ?? '';
  }
}

/** Finds a thing on a canvas by its id, a frame's title, a note's words or the name of what an embed stands for. */
function itemIn(c: K.WorldCanvas, given: unknown, what = 'that'): K.CanvasObject {
  const g = clean(given, 200);
  const byId = c.objects.find((o) => o.id === g);
  if (byId) return byId;
  const matches = c.objects.filter((o) => o.kind !== 'arrow' && o.kind !== 'stroke' && o.kind !== 'image' && lower(said(o)) === lower(g));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) throw new Refused(`More than one thing on ${c.name} reads “${g}”: give ${what}’s id from worlds_get_canvas.`);
  throw new Refused(`Nothing on ${c.name} is “${g}”. worlds_get_canvas lists what’s there with ids.`);
}

function frameIn(c: K.WorldCanvas, given: unknown): K.CanvasFrame {
  const f = itemIn(c, given, 'the frame');
  if (f.kind !== 'frame') throw new Refused(`“${clean(given, 120)}” isn’t a frame on ${c.name}.`);
  return f;
}

/** The world's card, map, timeline, tree or story an agent named. */
function refIn(world: World, of: K.CanvasEmbed['of'], given: unknown): string | undefined {
  if (of === 'graph') return undefined;
  const g = lower(clean(given, 160));
  const pick = <T extends { id: string; name: string }>(list: T[], extra?: (x: T) => boolean) => list.find((x) => x.id === clean(given, 160)) ?? list.find((x) => lower(x.name) === g) ?? (extra ? list.find(extra) : undefined);
  const found =
    of === 'card'
      ? pick(cardsOf(world.id).filter((c) => !c.archived), (c) => c.aliases.some((a) => lower(a) === g))
      : of === 'map'
        ? pick(mapsOf(world.id))
        : of === 'timeline'
          ? pick(timelinesOf(world.id))
          : of === 'tree'
            ? pick(treesOf(world.id))
            : pick(storiesOf(world.id));
  if (!found) throw new Refused(`There’s no ${of === 'tree' ? 'relation tree' : of} called “${clean(given, 160)}” in ${world.name}.${of === 'card' ? ' Make the card first (worlds_create_card), or check worlds_list_cards.' : ''}`);
  return found.id;
}

const noteColor = (given: unknown): string => {
  const names: Record<string, string> = { yellow: K.NOTE_COLORS[0], green: K.NOTE_COLORS[1], blue: K.NOTE_COLORS[2], pink: K.NOTE_COLORS[3], purple: K.NOTE_COLORS[4], orange: K.NOTE_COLORS[5], grey: K.NOTE_COLORS[6], gray: K.NOTE_COLORS[6] };
  return names[lower(clean(given, 20))] ?? K.NOTE_COLORS[0];
};
const tintOf = (given: unknown): TypeColor => (TYPE_COLORS as readonly string[]).includes(lower(clean(given, 20))) ? (lower(clean(given, 20)) as TypeColor) : 'blue';

/** A board in reading order: its frames, each with what's in it top to bottom and left to right, then the rest. */
function describe(c: K.WorldCanvas) {
  const all = new Map(c.objects.map((o) => [o.id, o]));
  const where = (o: K.CanvasObject) => {
    const b = K.boundsOf(all, o);
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) };
  };
  const reading = (a: K.CanvasObject, b: K.CanvasObject) => {
    const ba = K.boundsOf(all, a);
    const bb = K.boundsOf(all, b);
    return Math.abs(ba.y - bb.y) > 60 ? ba.y - bb.y : ba.x - bb.x;
  };
  const item = (o: K.CanvasObject) => ({
    id: o.id,
    kind: o.kind === 'embed' ? o.of : o.kind,
    says: said(o),
    ...(o.kind === 'note' ? { color: Object.entries({ yellow: 0, green: 1, blue: 2, pink: 3, purple: 4, orange: 5, grey: 6 }).find(([, i]) => K.NOTE_COLORS[i] === o.color)?.[0] ?? 'other' } : {}),
    ...(o.kind === 'embed' && o.refId ? { refId: o.refId } : {}),
    at: where(o),
  });
  const frames = c.objects.filter((o): o is K.CanvasFrame => o.kind === 'frame').sort(reading);
  const placed = new Set<string>();
  const framed = frames.map((f) => {
    const held = K.inFrame(c, f.id)
      .map((id) => all.get(id)!)
      .filter((o) => !placed.has(o.id))
      .sort(reading);
    held.forEach((o) => placed.add(o.id));
    return { id: f.id, title: f.title, tint: f.tint, at: where(f), holds: held.map(item) };
  });
  const loose = c.objects.filter((o) => o.kind !== 'frame' && o.kind !== 'arrow' && !placed.has(o.id)).sort(reading).map(item);
  const arrows = c.objects
    .filter((o): o is K.CanvasArrow => o.kind === 'arrow')
    .map((a) => {
      const end = (e: K.ArrowEnd) => (e.id && all.get(e.id) ? said(all.get(e.id)!) : `a spot at ${Math.round(e.x)}, ${Math.round(e.y)}`);
      return { id: a.id, reads: `${end(a.from)} → ${a.label ? `${a.label} → ` : ''}${end(a.to)}`, from: a.from.id, to: a.to.id, ...(a.label ? { label: a.label } : {}) };
    });
  return { id: c.id, name: c.name, frames: framed, outsideFrames: loose, arrows };
}

const SIZE: Record<string, { w: number; h: number }> = { note: { w: 200, h: 160 }, text: { w: 260, h: 40 }, frame: { w: 640, h: 420 }, card: { w: 260, h: 104 }, map: { w: 360, h: 260 }, timeline: { w: 340, h: 220 }, tree: { w: 300, h: 200 }, story: { w: 240, h: 150 }, graph: { w: 420, h: 320 } };

/** Where something new goes: given numbers, else beside the thing named, else free in the frame named, else free. */
function placeFor(c: K.WorldCanvas, size: { w: number; h: number }, spec: Args): { x: number; y: number } {
  if (typeof spec.x === 'number' && typeof spec.y === 'number') return { x: Math.round(spec.x), y: Math.round(spec.y) };
  if (spec.near) {
    const all = new Map(c.objects.map((o) => [o.id, o]));
    const n = K.boundsOf(all, itemIn(c, spec.near, 'the thing it goes near'));
    const others = c.objects.filter(K.isBoxed).map((o) => K.boundsOf(all, o));
    for (let i = 0; i < 20; i += 1) {
      const box = { x: n.x + n.w + 32 + i * (size.w + 24), y: n.y, ...size };
      if (!others.some((b) => K.overlaps(b, box))) return { x: box.x, y: box.y };
    }
    return { x: n.x, y: n.y + n.h + 32 };
  }
  if (spec.inFrame) return K.freeSpotIn(c, size.w, size.h, frameIn(c, spec.inFrame).id);
  return K.freeSpotIn(c, size.w, size.h);
}

function makeObject(world: World, c: K.WorldCanvas, spec: Args): K.CanvasObject {
  const kind = clean(spec.kind, 20) as 'note' | 'text' | 'frame' | 'card' | 'map' | 'timeline' | 'tree' | 'story' | 'graph';
  const size = { ...(SIZE[kind] ?? SIZE.note!) };
  if (kind === 'frame') {
    if (typeof spec.w === 'number') size.w = Math.max(120, Math.min(4000, spec.w));
    if (typeof spec.h === 'number') size.h = Math.max(120, Math.min(4000, spec.h));
  }
  const at = placeFor(c, size, spec);
  if (kind === 'note') return { id: mapId('note'), kind: 'note', ...at, ...size, text: clean(spec.text, K.CANVAS_LIMITS.text), color: noteColor(spec.color) };
  if (kind === 'text') {
    const words = clean(spec.text, K.CANVAS_LIMITS.text);
    const html = words.split(/\n{2,}/).map((p) => `<p>${p.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!).replace(/\n/g, '<br>')}</p>`).join('');
    return { id: mapId('text'), kind: 'text', ...at, ...size, h: Math.max(40, 24 * Math.ceil(words.length / 30)), html: K.cleanCanvasHtml(html), color: K.INK_COLORS[0] };
  }
  if (kind === 'frame') return { id: mapId('frame'), kind: 'frame', ...at, ...size, title: clean(spec.text ?? spec.title, 120) || 'Frame', tint: tintOf(spec.color) };
  if (['card', 'map', 'timeline', 'tree', 'story', 'graph'].includes(kind)) {
    const refId = refIn(world, kind as K.CanvasEmbed['of'], spec.name ?? spec.text);
    return { id: mapId('embed'), kind: 'embed', of: kind as K.CanvasEmbed['of'], ...(refId ? { refId } : {}), ...at, ...size };
  }
  throw new Refused(`“${kind}” isn’t something an agent can put on a canvas: a note, text, frame, card, map, timeline, tree, story or the graph.`);
}

async function addToCanvas(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { canvas, world } = canvasOf(args.canvasId);
  mustEdit(world, personId);
  const specs = Array.isArray(args.items) ? (args.items as Args[]).slice(0, 60) : [];
  if (!specs.length) throw new Refused('Say what to add in items: [{ kind: "note", text: "…" }, …].');
  let next = canvas;
  const made: { id: string; kind: string; says: string }[] = [];
  for (const spec of specs) {
    const o = makeObject(world, next, spec);
    next = { ...next, objects: [...next.objects, o] };
    made.push({ id: o.id, kind: o.kind === 'embed' ? o.of : o.kind, says: said(o) });
  }
  if (next.objects.length > K.CANVAS_LIMITS.objects) throw new Refused(`A canvas holds ${K.CANVAS_LIMITS.objects} things at most.`);
  const added = new Set(made.map((m) => m.id));
  await changeCanvas(canvas.id, (c) => ({ ...c, objects: [...c.objects, ...next.objects.filter((o) => added.has(o.id))] }), { by });
  return { result: { added: made }, summary: `Put ${made.length} thing${made.length === 1 ? '' : 's'} on ${canvas.name}` };
}

async function connect(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { canvas, world } = canvasOf(args.canvasId);
  mustEdit(world, personId);
  const from = itemIn(canvas, args.from, 'where the arrow starts');
  const to = itemIn(canvas, args.to, 'where the arrow ends');
  if (from.id === to.id) throw new Refused('An arrow goes from one thing to another.');
  if (!K.isBoxed(from) || !K.isBoxed(to)) throw new Refused('Arrows join notes, texts, shapes, frames, pictures and the world’s things.');
  const label = clean(args.label, 120);
  const arrow: K.CanvasArrow = {
    id: mapId('arrow'),
    kind: 'arrow',
    from: { id: from.id, x: from.x + from.w / 2, y: from.y + from.h / 2 },
    to: { id: to.id, x: to.x + to.w / 2, y: to.y + to.h / 2 },
    route: args.route === 'elbow' || args.route === 'curved' ? args.route : 'straight',
    dash: args.dashed === true ? 'dashed' : 'solid',
    color: K.INK_COLORS[0],
    ...(label ? { label } : {}),
  };
  await changeCanvas(canvas.id, (c) => ({ ...c, objects: [...c.objects, arrow] }), { by });
  return { result: { id: arrow.id, reads: `${said(from)} → ${label ? `${label} → ` : ''}${said(to)}` }, summary: `Joined ${said(from)} to ${said(to)} on ${canvas.name}` };
}

async function changeItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { canvas, world } = canvasOf(args.canvasId);
  mustEdit(world, personId);
  const item = itemIn(canvas, args.itemId);
  let next = canvas;
  if (args.inFrame !== undefined) {
    if (!K.isBoxed(item) || item.kind === 'frame') throw new Refused('Only things in boxes move into a frame (not arrows, drawings or frames).');
    const f = frameIn(next, args.inFrame);
    const spot = K.freeSpotIn(next, item.w, item.h, f.id);
    next = K.moveObjects(next, [item.id], spot.x - item.x, spot.y - item.y);
  }
  if (typeof args.x === 'number' || typeof args.y === 'number') {
    const now = next.objects.find((o) => o.id === item.id)!;
    if (!K.isBoxed(now)) throw new Refused('Only things in boxes are moved by x and y.');
    next = K.moveObjects(next, [item.id], typeof args.x === 'number' ? args.x - now.x : 0, typeof args.y === 'number' ? args.y - now.y : 0);
  }
  next = K.changeObjects(next, [item.id], (o) => {
    const t = args.text !== undefined ? clean(args.text, K.CANVAS_LIMITS.text) : undefined;
    if (o.kind === 'note') return { ...o, ...(t !== undefined ? { text: t } : {}), ...(args.color ? { color: noteColor(args.color) } : {}) };
    if (o.kind === 'shape') return { ...o, ...(t !== undefined ? { text: t } : {}) };
    if (o.kind === 'text' && t !== undefined) return { ...o, html: K.cleanCanvasHtml(t.split(/\n{2,}/).map((p) => `<p>${p.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!)}</p>`).join('')) };
    if (o.kind === 'frame') return { ...o, ...(t ? { title: t.slice(0, 120) } : {}), ...(args.color ? { tint: tintOf(args.color) } : {}), ...(typeof args.w === 'number' ? { w: Math.max(120, args.w) } : {}), ...(typeof args.h === 'number' ? { h: Math.max(120, args.h) } : {}) };
    if (o.kind === 'arrow') return { ...o, ...(args.label !== undefined ? { label: clean(args.label, 120) || undefined } : {}), ...(args.route === 'straight' || args.route === 'elbow' || args.route === 'curved' ? { route: args.route } : {}), ...(typeof args.dashed === 'boolean' ? { dash: args.dashed ? 'dashed' : 'solid' } : {}) };
    return o;
  });
  const changed = next.objects.find((o) => o.id === item.id)!;
  await changeCanvas(canvas.id, (c) => {
    // Only this thing (and what moved with it) is written over what's stored now.
    const moved = new Map(next.objects.map((o) => [o.id, o]));
    const touched = new Set([item.id, ...(item.kind === 'frame' ? K.inFrame(canvas, item.id) : [])]);
    return { ...c, objects: c.objects.map((o) => (touched.has(o.id) && moved.has(o.id) ? moved.get(o.id)! : o)) };
  }, { by });
  return { result: { id: changed.id, says: said(changed) }, summary: `Changed ${said(changed) || 'something'} on ${canvas.name}` };
}

async function removeItems(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { canvas, world } = canvasOf(args.canvasId);
  mustEdit(world, personId);
  const given = Array.isArray(args.itemIds) ? args.itemIds : [args.itemId];
  const items = given.filter(Boolean).slice(0, 60).map((g) => itemIn(canvas, g));
  if (!items.length) throw new Refused('Say which thing to take off (itemId).');
  await changeCanvas(canvas.id, (c) => K.removeObjects(c, items.map((o) => o.id)), { by });
  return { result: { removed: items.map((o) => ({ id: o.id, says: said(o) })) }, summary: `Took ${items.length} thing${items.length === 1 ? '' : 's'} off ${canvas.name}` };
}

export async function runCanvasTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  switch (tool) {
    case 'worlds_list_canvases': {
      const world = worldOf(args.worldId);
      const list = canvasesOf(world.id);
      return { result: list.map((c) => ({ id: c.id, name: c.name, holds: K.canvasSummary(c), frames: c.objects.filter((o): o is K.CanvasFrame => o.kind === 'frame').map((f) => f.title) })), summary: `Listed ${list.length} canvas${list.length === 1 ? '' : 'es'} in ${world.name}` };
    }
    case 'worlds_get_canvas': {
      const { canvas } = canvasOf(args.canvasId);
      return { result: describe(canvas), summary: `Read the canvas ${canvas.name}` };
    }
    case 'worlds_create_canvas': {
      const world = worldOf(args.worldId);
      mustEdit(world, personId);
      const name = clean(args.name, K.CANVAS_LIMITS.name);
      if (!name) throw new Refused('A canvas needs a name.');
      const start = (K.CANVAS_STARTS as readonly string[]).includes(String(args.start)) ? (args.start as K.CanvasStart) : 'blank';
      const c = await saveCanvas({ ...K.newCanvas({ id: mapId('canvas'), worldId: world.id, name, by: personId, at: new Date().toISOString() }), objects: K.starterObjects(start, mapId) }, { by });
      return { result: describe(c), summary: `Made the canvas ${c.name}` };
    }
    case 'worlds_add_to_canvas':
      return addToCanvas(personId, args, by);
    case 'worlds_connect_on_canvas':
      return connect(personId, args, by);
    case 'worlds_change_canvas_item':
      return changeItem(personId, args, by);
    case 'worlds_remove_canvas_item':
      return removeItems(personId, args, by);
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
