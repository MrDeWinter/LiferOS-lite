import type { PersonId } from '../../types/crm';
import * as C from '../worlds/calendar';
import { mapId } from '../worlds/maps';
import { canEditWorld, TYPE_COLORS, type Card, type TypeColor, type World } from '../worlds/model';
import { cardById, cardsOf, changeTimeline, changeTree, saveTimeline, saveTree, saveWorld, timelineById, timelinesOf, treeById, treesOf, worldById, worldsState } from '../worlds/store';
import * as TL from '../worlds/timelines';
import * as T from '../worlds/trees';
import { Refused, clean } from './shared';

/**
 * Worlds' history for AI apps (area `worlds`, parts `timelines` and `trees`; tools in tools/worlds.mjs): the world's
 * calendar, its timelines (events and ages, dated as the world writes dates) and its relation trees (people and the
 * ties between them), changed through the same rules the person's screens use and saved from what's stored at that
 * moment. Agents add, change and take away what's on a timeline or a tree; whole timelines and trees are deleted only
 * by the person.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

export const HISTORY_TOOLS = new Set([
  'worlds_get_calendar',
  'worlds_set_calendar',
  'worlds_list_timelines',
  'worlds_get_timeline',
  'worlds_create_timeline',
  'worlds_add_event',
  'worlds_add_age',
  'worlds_change_timeline_item',
  'worlds_remove_timeline_item',
  'worlds_list_trees',
  'worlds_get_tree',
  'worlds_create_tree',
  'worlds_add_relation',
  'worlds_change_tree_item',
  'worlds_remove_tree_item',
]);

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
const calOf = (world: World) => (world.calendar ? C.cleanCalendar(world.calendar) : C.DEFAULT_CALENDAR);
const cardName = (id: string) => cardById(id)?.name;

function cardIn(world: World, given: unknown): Card {
  const g = clean(given, 120);
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  const c = cards.find((x) => x.id === g) ?? cards.find((x) => x.name.toLowerCase() === g.toLowerCase()) ?? cards.find((x) => x.aliases.some((a) => a.toLowerCase() === g.toLowerCase()));
  if (!c) throw new Refused(`There’s no card called “${g}” in ${world.name}. Make it first (worlds_create_card), or check worlds_list_cards.`);
  return c;
}
const cardsIn = (world: World, given: unknown) => (Array.isArray(given) ? given : given ? [given] : []).map((g) => cardIn(world, g).id);

function dateIn(world: World, given: unknown, what: string): C.DateParts {
  const cal = calOf(world);
  const text = clean(given, 120);
  const parsed = text ? C.parseDate(cal, text) : null;
  if (!parsed) throw new Refused(`“${text}” isn’t a date in ${world.name}’s calendar (${what}). Write it as the world does, e.g. “${C.dateName(cal, { y: 411, m: 0, d: 2 })}” or “${C.yearName(cal, 411)}”; worlds_get_calendar says how.`);
  return parsed;
}

function describeCalendar(world: World) {
  const cal = calOf(world);
  return {
    set: !!world.calendar,
    kind: cal.preset === 'earth' ? 'like Earth' : cal.preset === 'simple' ? 'simple: 12 months of 30 days' : 'the world’s own',
    months: cal.months.map((m) => ({ name: m.name, days: m.days })),
    hoursPerDay: cal.hoursPerDay,
    yearZero: cal.yearZero,
    ...(cal.after ? { after: cal.after } : {}),
    ...(cal.before ? { before: cal.before } : {}),
    eras: cal.eras.map((e) => ({ name: e.name, suffix: e.suffix, startsIn: C.yearName({ ...cal, eras: [] }, e.start) })),
    examples: [C.yearName(cal, 411), C.dateName(cal, { y: 411, m: Math.min(2, cal.months.length - 1) }), C.dateName(cal, { y: 411, m: 0, d: 2 })],
  };
}

async function setCalendar(personId: PersonId, args: Args): Promise<Answer> {
  const world = worldOf(args.worldId);
  mustEdit(world, personId);
  const preset = args.preset === 'earth' || args.preset === 'simple' ? args.preset : 'own';
  let cal: C.WorldCalendar;
  if (preset !== 'own') cal = C.CALENDAR_PRESETS[preset];
  else {
    const was = calOf(world);
    const yearZero = typeof args.yearZero === 'boolean' ? args.yearZero : was.yearZero;
    cal = C.cleanCalendar({
      preset: 'own',
      months: Array.isArray(args.months) ? args.months : was.months,
      hoursPerDay: typeof args.hoursPerDay === 'number' ? args.hoursPerDay : was.hoursPerDay,
      yearZero,
      after: args.after !== undefined ? clean(args.after, 12) : was.after,
      before: args.before !== undefined ? clean(args.before, 12) : was.before,
      eras: Array.isArray(args.eras)
        ? args.eras.map((e) => {
            const ee = e as Record<string, unknown>;
            const start = typeof ee.startsInYear === 'number' ? ee.startsInYear - (yearZero ? 0 : 1) : 0;
            return { id: mapId('era'), name: clean(ee.name, 60), suffix: clean(ee.suffix, 12), start };
          })
        : was.eras,
    });
  }
  await saveWorld({ ...world, calendar: cal });
  return { result: describeCalendar({ ...world, calendar: cal }), summary: `Set ${world.name}’s calendar` };
}

// ---- Timelines ----

function timelineOf(id: unknown): { timeline: TL.Timeline; world: World } {
  ready();
  const timeline = timelineById(clean(id, 80));
  if (!timeline) throw new Refused('There’s no timeline with that id here. worlds_list_timelines lists them.');
  const world = worldById(timeline.worldId);
  if (!world) throw new Refused('That timeline’s world isn’t here any more.');
  return { timeline, world };
}

function laneFor(t: TL.Timeline, given: unknown): { timeline: TL.Timeline; laneId: string } {
  const g = clean(given, 60);
  if (!g) return { timeline: t, laneId: t.lanes[0]!.id };
  const found = t.lanes.find((l) => l.id === g || l.name.toLowerCase() === g.toLowerCase());
  if (found) return { timeline: t, laneId: found.id };
  if (t.lanes.length >= TL.TIMELINE_LIMITS.lanes) throw new Refused(`A timeline has ${TL.TIMELINE_LIMITS.lanes} lanes at most.`);
  const id = mapId('lane');
  return { timeline: { ...t, lanes: [...t.lanes, { id, name: g }] }, laneId: id };
}

function getTimeline(args: Args): Answer {
  const { timeline, world } = timelineOf(args.timelineId);
  const cal = calOf(world);
  const lane = (id: string) => timeline.lanes.find((l) => l.id === id)?.name ?? id;
  const events = [...timeline.events].sort((a, b) => C.toHours(cal, a.at) - C.toHours(cal, b.at));
  const ages = [...timeline.ages].map((a) => TL.orderedAge(cal, a)).sort((a, b) => C.toHours(cal, a.start) - C.toHours(cal, b.start));
  return {
    result: {
      id: timeline.id,
      name: timeline.name,
      datesAsExactAs: timeline.precision,
      lanes: timeline.lanes.map((l) => l.name),
      ages: ages.map((a) => ({ id: a.id, name: a.name, from: C.dateName(cal, a.start), to: C.dateName(cal, a.end), lasts: C.spanName(cal, C.toHours(cal, a.end) - C.toHours(cal, a.start)), ...(a.cardIds.length ? { cards: a.cardIds.map((id) => cardName(id) ?? id) } : {}), ...(a.description ? { about: a.description } : {}) })),
      events: events.map((e) => ({ id: e.id, name: TL.eventName(e, cardName), when: C.dateName(cal, e.at), ...(timeline.lanes.length > 1 ? { lane: lane(e.laneId) } : {}), ...(e.cardIds.length ? { cards: e.cardIds.map((id) => cardName(id) ?? id) } : {}), ...(e.description ? { about: e.description } : {}) })),
    },
    summary: `Read the timeline ${timeline.name}`,
  };
}

async function createTimeline(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const world = worldOf(args.worldId);
  mustEdit(world, personId);
  const name = clean(args.name, TL.TIMELINE_LIMITS.name);
  if (!name) throw new Refused('A timeline needs a name.');
  const precision = (C.PRECISIONS as string[]).includes(String(args.precision)) ? (args.precision as C.Precision) : 'year';
  const t = await saveTimeline(TL.newTimeline({ id: mapId('timeline'), worldId: world.id, name, precision, by: personId, at: new Date().toISOString() }), { by });
  return { result: { id: t.id, name: t.name, calendarSet: !!world.calendar }, summary: `Made the timeline ${t.name}` };
}

async function addEvent(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { timeline, world } = timelineOf(args.timelineId);
  mustEdit(world, personId);
  const at = C.toPrecision(dateIn(world, args.when, 'when'), timeline.precision === 'year' ? 'hour' : 'hour');
  const cards = cardsIn(world, args.cards);
  const name = clean(args.name, TL.TIMELINE_LIMITS.name);
  if (!name && !cards.length) throw new Refused('An event needs a name or a card it’s about.');
  const id = mapId('event');
  await changeTimeline(
    timeline.id,
    (t) => {
      const { timeline: next, laneId } = laneFor(t, args.lane);
      return { ...next, events: [...next.events, { id, laneId, at, cardIds: cards, ...(name ? { name } : {}), ...(clean(args.description, TL.TIMELINE_LIMITS.text) ? { description: clean(args.description, TL.TIMELINE_LIMITS.text) } : {}) }] };
    },
    { by },
  );
  return { result: { id, name: name || cardName(cards[0]!), when: C.dateName(calOf(world), at) }, summary: `Put ${name || cardName(cards[0]!)} on ${timeline.name}` };
}

async function addAge(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { timeline, world } = timelineOf(args.timelineId);
  mustEdit(world, personId);
  const name = clean(args.name, TL.TIMELINE_LIMITS.name);
  if (!name) throw new Refused('An age needs a name.');
  const start = dateIn(world, args.from, 'from');
  const end = dateIn(world, args.to, 'to');
  const color = TYPE_COLORS.includes(args.color as TypeColor) ? (args.color as TypeColor) : TYPE_COLORS[timeline.ages.length % TYPE_COLORS.length]!;
  const id = mapId('age');
  await changeTimeline(timeline.id, (t) => ({ ...t, ages: [...t.ages, TL.orderedAge(calOf(world), { id, name, start, end, color, cardIds: cardsIn(world, args.cards), ...(clean(args.description, TL.TIMELINE_LIMITS.text) ? { description: clean(args.description, TL.TIMELINE_LIMITS.text) } : {}) })] }), { by });
  return { result: { id, name }, summary: `Put the age ${name} on ${timeline.name}` };
}

async function changeTimelineItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { timeline, world } = timelineOf(args.timelineId);
  mustEdit(world, personId);
  const itemId = clean(args.itemId, 80);
  const event = timeline.events.find((e) => e.id === itemId);
  const age = timeline.ages.find((a) => a.id === itemId);
  if (!event && !age) throw new Refused(`Nothing on ${timeline.name} has that id. worlds_get_timeline lists its events and ages.`);
  const when = args.when !== undefined ? dateIn(world, args.when, 'when') : undefined;
  const from = args.from !== undefined ? dateIn(world, args.from, 'from') : undefined;
  const to = args.to !== undefined ? dateIn(world, args.to, 'to') : undefined;
  const cards = args.cards !== undefined ? cardsIn(world, args.cards) : undefined;
  const name = args.name !== undefined ? clean(args.name, TL.TIMELINE_LIMITS.name) : undefined;
  const about = args.description !== undefined ? clean(args.description, TL.TIMELINE_LIMITS.text) : undefined;
  await changeTimeline(
    timeline.id,
    (t) => {
      let next = t;
      let laneId: string | undefined;
      if (args.lane !== undefined && event) ({ timeline: next, laneId } = laneFor(next, args.lane));
      return {
        ...next,
        events: next.events.map((e) =>
          e.id !== itemId
            ? e
            : (() => {
                const out: TL.TimelineEvent = { ...e, ...(when ? { at: when } : {}), ...(laneId ? { laneId } : {}), ...(cards ? { cardIds: cards } : {}) };
                if (name !== undefined) {
                  if (name) out.name = name;
                  else delete out.name;
                }
                if (about !== undefined) {
                  if (about) out.description = about;
                  else delete out.description;
                }
                if (out.starId && !out.cardIds.includes(out.starId)) delete out.starId;
                if (!out.name && !out.cardIds.length) throw new Refused('An event needs a name or a card it’s about.');
                return out;
              })(),
        ),
        ages: next.ages.map((a) => (a.id !== itemId ? a : TL.orderedAge(calOf(world), { ...a, ...(from ? { start: from } : {}), ...(to ? { end: to } : {}), ...(cards ? { cardIds: cards } : {}), ...(name ? { name } : {}), ...(about !== undefined ? { description: about || undefined } : {}) }))),
      };
    },
    { by },
  );
  return { result: { id: itemId, changed: true }, summary: `Changed ${event ? 'an event' : 'an age'} on ${timeline.name}` };
}

async function removeTimelineItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { timeline, world } = timelineOf(args.timelineId);
  mustEdit(world, personId);
  const itemId = clean(args.itemId, 80);
  const kind = timeline.events.some((e) => e.id === itemId) ? 'event' : timeline.ages.some((a) => a.id === itemId) ? 'age' : null;
  if (!kind) throw new Refused(`Nothing on ${timeline.name} has that id. worlds_get_timeline lists its events and ages.`);
  await changeTimeline(timeline.id, (t) => ({ ...t, events: t.events.filter((e) => e.id !== itemId), ages: t.ages.filter((a) => a.id !== itemId) }), { by });
  return { result: { id: itemId, removed: kind }, summary: `Took an ${kind} off ${timeline.name}` };
}

// ---- Trees ----

function treeOf(id: unknown): { tree: T.RelationTree; world: World } {
  ready();
  const tree = treeById(clean(id, 80));
  if (!tree) throw new Refused('There’s no tree with that id here. worlds_list_trees lists them.');
  const world = worldById(tree.worldId);
  if (!world) throw new Refused('That tree’s world isn’t here any more.');
  return { tree, world };
}
function versionIn(tree: T.RelationTree, given: unknown): T.TreeVersion {
  const g = clean(given, 60);
  if (!g) return tree.versions[0]!;
  const v = tree.versions.find((x) => x.id === g || x.name.toLowerCase() === g.toLowerCase());
  if (!v) throw new Refused(`${tree.name} has no version called “${g}”. Its versions: ${tree.versions.map((x) => x.name).join(', ')}.`);
  return v;
}
function kindIn(tree: T.RelationTree, given: unknown): T.TieKind {
  const g = clean(given, 40).toLowerCase();
  const k = tree.tieKinds.find((x) => x.id === g || x.name.toLowerCase() === g) ?? tree.tieKinds.find((x) => x.name.toLowerCase().startsWith(g) && g.length >= 3);
  if (!k) throw new Refused(`${tree.name} has no tie called “${given}”. Its ties: ${tree.tieKinds.map((x) => x.name).join(', ')}.`);
  return k;
}
/** A person in a version: by their id there, their card's name, or the name they have there. */
function personIn(world: World, v: T.TreeVersion, given: unknown): T.TreeNode | undefined {
  const g = clean(given, 120).toLowerCase();
  return v.nodes.find((n) => n.id.toLowerCase() === g) ?? v.nodes.find((n) => T.nodeName(n, cardName).toLowerCase() === g) ?? v.nodes.find((n) => n.cardId && cardById(n.cardId)?.aliases.some((a) => a.toLowerCase() === g));
}
/** Someone new: the world's card by that name when there is one, else just the name. */
function whoFor(world: World, given: unknown): { cardId: string } | { name: string } {
  const g = clean(given, 120);
  if (!g) throw new Refused('Give the person’s name.');
  const c = cardsOf(world.id).find((x) => !x.archived && (x.name.toLowerCase() === g.toLowerCase() || x.aliases.some((a) => a.toLowerCase() === g.toLowerCase())));
  return c ? { cardId: c.id } : { name: g };
}

function getTree(args: Args): Answer {
  const { tree, world } = treeOf(args.treeId);
  const v = versionIn(tree, args.version);
  return {
    result: {
      id: tree.id,
      name: tree.name,
      kind: T.PRESET_NAMES[tree.preset].name,
      ties: tree.tieKinds.map((k) => ({ name: k.name, drawn: k.shape === 'partner' ? 'side by side' : k.shape === 'down' ? 'above and below' : 'other' })),
      versions: tree.versions.map((x) => x.name),
      version: v.name,
      people: v.nodes.map((n) => ({ id: n.id, name: T.nodeName(n, cardName), ...(n.cardId ? { cardId: n.cardId } : { notACard: true }), ...(n.deceased ? { died: true } : {}) })),
      relations: v.ties.map((t) => {
        const { from, to } = T.tieEnds(v, t);
        return { id: t.id, from: from.map((n) => T.nodeName(n, cardName)).join(' and '), tie: t.label || T.kindOf(tree, t.kindId)?.name, to: to ? T.nodeName(to, cardName) : '' };
      }),
    },
    summary: `Read the tree ${tree.name}${tree.versions.length > 1 ? ` (${v.name})` : ''} in ${world.name}`,
  };
}

async function createTree(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const world = worldOf(args.worldId);
  mustEdit(world, personId);
  const name = clean(args.name, T.TREE_LIMITS.name);
  if (!name) throw new Refused('A tree needs a name.');
  const preset = T.TREE_PRESETS.includes(args.kind as T.TreePreset) ? (args.kind as T.TreePreset) : 'family';
  const tree = await saveTree(T.newTree({ id: mapId('tree'), worldId: world.id, name, preset, by: personId, at: new Date().toISOString() }), { by });
  return { result: { id: tree.id, name: tree.name, ties: tree.tieKinds.map((k) => k.name) }, summary: `Made the tree ${tree.name}` };
}

async function addRelation(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { tree, world } = treeOf(args.treeId);
  mustEdit(world, personId);
  const kind = kindIn(tree, args.tie);
  const versionId = versionIn(tree, args.version).id;
  let said = '';
  await changeTree(
    tree.id,
    (t) => {
      let v = T.versionOf(t, versionId);
      let a = personIn(world, v, args.from);
      let b = personIn(world, v, args.to);
      if (!a && !b) {
        // Nobody there yet: the first goes in the middle, the second next to them.
        const id = mapId('node');
        const spot = T.freeSpot(v, 0, 0);
        v = { ...v, nodes: [...v.nodes, { id, x: spot.x, y: spot.y, ...whoFor(world, args.from) }] };
        a = v.nodes.find((n) => n.id === id);
      }
      if (a && !b) {
        const side: T.Side = kind.shape === 'down' ? 'down' : 'right';
        const placed = T.addRelative(t, v, a.id, side, whoFor(world, args.to), { node: mapId('node'), tie: mapId('tie') });
        v = placed.version;
        // addRelative chose the tree's own kind for that side: make it the one asked for.
        const last = v.ties[v.ties.length - 1]!;
        v = { ...v, ties: v.ties.map((x) => (x.id === last.id ? { ...x, kindId: kind.id } : x)) };
      } else if (!a && b) {
        const side: T.Side = kind.shape === 'down' ? 'up' : 'left';
        const placed = T.addRelative(t, v, b.id, side, whoFor(world, args.from), { node: mapId('node'), tie: mapId('tie') });
        v = placed.version;
        const last = v.ties[v.ties.length - 1]!;
        v = { ...v, ties: v.ties.map((x) => (x.id === last.id ? { ...x, kindId: kind.id } : x)) };
      } else if (a && b) {
        v = T.connect(v, a.id, b.id, kind.id);
      }
      said = `${clean(args.from, 120)} — ${kind.name.toLowerCase()} — ${clean(args.to, 120)}`;
      return T.withVersion(t, v);
    },
    { by },
  );
  return { result: { added: said }, summary: `Added to ${tree.name}: ${said}` };
}

async function changeTreeItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { tree, world } = treeOf(args.treeId);
  mustEdit(world, personId);
  const v = versionIn(tree, args.version);
  const itemId = clean(args.itemId, 80);
  const node = v.nodes.find((n) => n.id === itemId);
  const tie = v.ties.find((t) => t.id === itemId);
  if (!node && !tie) throw new Refused(`Nothing in ${tree.name} has that id. worlds_get_tree lists its people and relations.`);
  const kind = args.tie !== undefined && tie ? kindIn(tree, args.tie) : undefined;
  const card = args.card ? cardIn(world, args.card) : undefined;
  await changeTree(
    tree.id,
    (t) => {
      const ver = T.versionOf(t, v.id);
      return T.withVersion(t, {
        ...ver,
        nodes: ver.nodes.map((n) => {
          if (n.id !== itemId) return n;
          const out: T.TreeNode = { ...n, ...(typeof args.died === 'boolean' ? { deceased: args.died || undefined } : {}) };
          if (card) {
            out.cardId = card.id;
            delete out.name;
          } else if (args.name !== undefined && !n.cardId && clean(args.name, 120)) out.name = clean(args.name, 120);
          return out;
        }),
        ties: ver.ties.map((x) => (x.id !== itemId ? x : { ...x, ...(kind ? { kindId: kind.id } : {}), ...(args.label !== undefined ? { label: clean(args.label, T.TREE_LIMITS.label) || undefined } : {}) })),
      });
    },
    { by },
  );
  return { result: { id: itemId, changed: true }, summary: `Changed ${node ? 'someone' : 'a relation'} in ${tree.name}` };
}

async function removeTreeItem(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { tree, world } = treeOf(args.treeId);
  mustEdit(world, personId);
  const v = versionIn(tree, args.version);
  const itemId = clean(args.itemId, 80);
  const isNode = v.nodes.some((n) => n.id === itemId);
  if (!isNode && !v.ties.some((t) => t.id === itemId)) throw new Refused(`Nothing in ${tree.name} has that id. worlds_get_tree lists its people and relations.`);
  await changeTree(tree.id, (t) => T.withVersion(t, isNode ? T.removeNode(T.versionOf(t, v.id), itemId) : T.removeTie(T.versionOf(t, v.id), itemId)), { by });
  return { result: { id: itemId, removed: isNode ? 'person' : 'relation' }, summary: `Took ${isNode ? 'someone' : 'a relation'} out of ${tree.name}` };
}

export async function runHistoryTool(personId: PersonId, tool: string, args: Args, by: string): Promise<Answer> {
  switch (tool) {
    case 'worlds_get_calendar':
      return { result: describeCalendar(worldOf(args.worldId)), summary: 'Read the world’s calendar' };
    case 'worlds_set_calendar':
      return setCalendar(personId, args);
    case 'worlds_list_timelines': {
      const world = worldOf(args.worldId);
      const cal = calOf(world);
      const list = timelinesOf(world.id);
      return {
        result: list.map((t) => {
          const span = TL.timelineSpan(cal, t);
          return { id: t.id, name: t.name, events: t.events.length, ages: t.ages.length, lanes: t.lanes.map((l) => l.name), ...(span && t.events.length + t.ages.length ? { covers: `${C.yearName(cal, C.fromHours(cal, span.from, 'year').y)} to ${C.yearName(cal, C.fromHours(cal, span.to, 'year').y)}` } : {}) };
        }),
        summary: `Listed ${list.length} timeline${list.length === 1 ? '' : 's'} in ${world.name}`,
      };
    }
    case 'worlds_get_timeline':
      return getTimeline(args);
    case 'worlds_create_timeline':
      return createTimeline(personId, args, by);
    case 'worlds_add_event':
      return addEvent(personId, args, by);
    case 'worlds_add_age':
      return addAge(personId, args, by);
    case 'worlds_change_timeline_item':
      return changeTimelineItem(personId, args, by);
    case 'worlds_remove_timeline_item':
      return removeTimelineItem(personId, args, by);
    case 'worlds_list_trees': {
      const world = worldOf(args.worldId);
      const list = treesOf(world.id);
      return { result: list.map((t) => ({ id: t.id, name: t.name, kind: T.PRESET_NAMES[t.preset].name, people: t.versions[0]!.nodes.length, versions: t.versions.map((v) => v.name) })), summary: `Listed ${list.length} tree${list.length === 1 ? '' : 's'} in ${world.name}` };
    }
    case 'worlds_get_tree':
      return getTree(args);
    case 'worlds_create_tree':
      return createTree(personId, args, by);
    case 'worlds_add_relation':
      return addRelation(personId, args, by);
    case 'worlds_change_tree_item':
      return changeTreeItem(personId, args, by);
    case 'worlds_remove_tree_item':
      return removeTreeItem(personId, args, by);
    default:
      throw new Refused(`LiferOS doesn’t know ${tool}.`);
  }
}
