import type { PersonId } from '../../types/crm';
import * as M from '../worlds/maps';
import * as K from '../worlds/canvas';
import * as S from '../worlds/spotComments';
import { canEditWorld, type World } from '../worlds/model';
import { canvasById, cardById, changeCanvas, changeMap, mapById, worldById, worldsState } from '../worlds/store';
import { Refused, clean } from './shared';

/**
 * Comments pinned to spots on maps and canvases, for AI apps (area `worlds`, parts `maps` and `canvas`; Stage 23): read
 * them, with who wrote each and its replies; comment at a point or next to something by its name; reply; resolve or
 * open again. An agent's comment is the person's, marked as the agent's, and agents never change or delete what
 * anyone wrote.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const COMMENT_TOOLS = new Set(['worlds_map_comments', 'worlds_comment_on_map', 'worlds_canvas_comments', 'worlds_comment_on_canvas']);

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}
function worldFor(id: string, personId: PersonId, edit: boolean): World {
  const world = worldById(id);
  if (!world) throw new Refused('That world isn’t here any more.');
  if (edit && !canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so they can’t comment on it.`);
  return world;
}

const describe = (list: readonly S.SpotComment[], resolved: boolean) =>
  list
    .filter((c) => resolved || !c.resolved)
    .map((c) => ({
      id: c.id,
      at: [Math.round(c.x), Math.round(c.y)],
      by: c.agent ? `${c.agent} (an agent)` : 'a person',
      when: c.at,
      text: c.text,
      ...(c.resolved ? { resolved: true } : {}),
      replies: c.replies.map((r) => ({ id: r.id, by: r.agent ? `${r.agent} (an agent)` : 'a person', when: r.at, text: r.text })),
    }));

/** A point on a map from what an agent said: [x, y], or next to a pin, label, region or placed asset by name. */
function mapPoint(map: M.WorldMap, args: Args): { x: number; y: number } {
  if (Array.isArray(args.at) && typeof args.at[0] === 'number' && typeof args.at[1] === 'number') return { x: Math.min(map.picture.width, Math.max(0, args.at[0])), y: Math.min(map.picture.height, Math.max(0, args.at[1])) };
  const g = clean(args.near, 120).toLowerCase();
  if (!g) throw new Refused('Give at ([x, y] in the picture’s pixels) or near (a pin’s, label’s, region’s or placed asset’s name).');
  const name = (p: { name?: string; cardId?: string }) => (p.name ?? (p.cardId ? cardById(p.cardId)?.name : '') ?? '').toLowerCase();
  const pin = map.pins.find((p) => p.id === g || name(p) === g);
  if (pin) return { x: pin.x + 18, y: pin.y - 18 };
  const label = map.labels.find((l) => l.id === g || l.text.toLowerCase() === g);
  if (label) return { x: label.x, y: label.y - 20 };
  const deco = (map.decorations ?? []).find((d) => d.id === g || name(d) === g);
  if (deco) return { x: deco.x + deco.size / 2, y: deco.y - deco.size / 2 };
  const region = map.regions.find((r) => r.id === g || (r.label?.text ?? '').toLowerCase() === g || name(r) === g);
  if (region) return M.ringCentre(M.ringOf(map, region));
  throw new Refused(`${map.name} has nothing called “${clean(args.near, 120)}” to comment next to. worlds_get_map lists its pins, labels and regions.`);
}

/** A point on a canvas: [x, y] on the board, or next to one of its things by what it says. */
function canvasPoint(c: K.WorldCanvas, args: Args): { x: number; y: number } {
  if (Array.isArray(args.at) && typeof args.at[0] === 'number' && typeof args.at[1] === 'number') return { x: args.at[0], y: args.at[1] };
  const g = clean(args.near, 120).toLowerCase();
  if (!g) throw new Refused('Give at ([x, y] on the board) or near (one of its things, by its id or what it says).');
  const byId = new Map(c.objects.map((o) => [o.id, o]));
  const o = c.objects.find((x) => x.id === g) ?? c.objects.find((x) => JSON.stringify(x).toLowerCase().includes(g) && x.kind !== 'arrow' && x.kind !== 'stroke');
  if (!o) throw new Refused(`There’s nothing like “${clean(args.near, 120)}” on ${c.name}. worlds_get_canvas lists what is.`);
  const b = K.boundsOf(byId, o);
  return { x: b.x + b.w, y: b.y };
}

/** A comment, a reply or a resolving on a list, as an agent asked. */
function changed(list: S.SpotComment[], args: Args, personId: PersonId, by: string, point: () => { x: number; y: number }): { list: S.SpotComment[]; said: string } {
  const at = new Date().toISOString();
  const target = clean(args.replyTo ?? args.comment, 80);
  if (typeof args.resolve === 'boolean') {
    if (!list.some((c) => c.id === target)) throw new Refused('Give the comment’s id (from the list) to resolve it or open it again.');
    return { list: S.resolveSpot(list, target, args.resolve ? personId : null, at), said: args.resolve ? 'resolved' : 'opened again' };
  }
  const text = typeof args.text === 'string' ? args.text : '';
  try {
    if (target) return { list: S.replyToSpot(list, target, { by: personId, agent: by, text, at }), said: 'replied' };
    return { list: S.addSpotComment(list, { ...point(), by: personId, agent: by, text, at }), said: 'commented' };
  } catch (e) {
    if (e instanceof Refused) throw e;
    throw new Refused(e instanceof Error ? e.message : String(e));
  }
}

export async function runCommentTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  ready();
  if (tool === 'worlds_map_comments' || tool === 'worlds_comment_on_map') {
    const map = mapById(clean(args.mapId, 80));
    if (!map) throw new Refused('There’s no map with that id here. worlds_list_maps lists a world’s maps.');
    worldFor(map.worldId, personId, tool === 'worlds_comment_on_map');
    if (tool === 'worlds_map_comments') return { result: { map: map.name, comments: describe(map.comments ?? [], args.resolved === true), note: 'Positions are the picture’s pixels.' }, summary: `Read the comments on ${map.name}` };
    let said = '';
    const saved = await changeMap(map.id, (m) => {
      const r = changed(m.comments ?? [], args, personId, by, () => mapPoint(m, args));
      said = r.said;
      return { ...m, comments: r.list };
    }, { by });
    return { result: { said, comments: (saved.comments ?? []).filter((c) => !c.resolved).length }, summary: `${said[0]!.toUpperCase()}${said.slice(1)} on ${map.name}` };
  }
  const canvas = canvasById(clean(args.canvasId, 80));
  if (!canvas) throw new Refused('There’s no canvas with that id here. worlds_list_canvases lists them.');
  worldFor(canvas.worldId, personId, tool === 'worlds_comment_on_canvas');
  if (tool === 'worlds_canvas_comments') return { result: { canvas: canvas.name, comments: describe(canvas.comments ?? [], args.resolved === true), note: 'Positions are on the board, as worlds_get_canvas gives things’ places.' }, summary: `Read the comments on ${canvas.name}` };
  let said = '';
  const saved = await changeCanvas(canvas.id, (c) => {
    const r = changed(c.comments ?? [], args, personId, by, () => canvasPoint(c, args));
    said = r.said;
    return { ...c, comments: r.list };
  }, { by });
  return { result: { said, comments: (saved.comments ?? []).filter((c) => !c.resolved).length }, summary: `${said[0]!.toUpperCase()}${said.slice(1)} on ${canvas.name}` };
}
