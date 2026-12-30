import type { PersonId } from '../../types/crm';
import { mentionsOf, cardTexts } from '../worlds/backlinks';
import { canEditWorld, cleanType, newId, propertiesOf, typeAndBelow, typeOf, type Card, type CardType, type PropertyDef, type PropertyValue, type World } from '../worlds/model';
import { buildNameIndex, htmlToText, suggestedAliases } from '../worlds/names';
import { archiveCard, cardById, cardsOf, mapsOf, saveCard, saveWorld, worldById, worldsState } from '../worlds/store';
import { htmlToMarkdown, markdownToHtml } from './markdown';
import { MAP_TOOLS, runMapTool } from './worldMaps';
import { HISTORY_TOOLS, runHistoryTool } from './worldHistory';
import { WRITING_TOOLS, runWritingTool } from './worldWriting';
import { CANVAS_TOOLS, runCanvasTool } from './worldCanvas';
import { SITE_TOOLS, runSiteTool } from './worldSites';
import { LANGUAGE_TOOLS, runLanguageTool } from './worldLanguages';
import { PAINT_TOOLS, runPaintTool } from './worldPaint';
import { DECOR_TOOLS, runDecorTool } from './worldDecor';
import { COMMENT_TOOLS, runCommentTool } from './worldComments';
import { JOURNEY_TOOLS, runJourneyTool } from './worldJourneys';
import { CITY_TOOLS, runCityTool } from './worldCity';
import { SPACE_TOOLS, runSpaceTool } from './worldSpace';
import { ROUTE_TOOLS, runRouteTool } from './worldRoutes';
import { NATION_TOOLS, runNationTool } from './worldNations';
import { FLOOR_TOOLS, runFloorTool } from './worldFloor';
import { Refused, clean, firstName, type ConnectorJob, type People } from './shared';

/**
 * Worlds for AI apps (Settings → AI connections, area `worlds`; the tools are described in tools/worlds.mjs): the
 * person's story worlds, their cards and card types, changed through Worlds' own store as the person's buttons
 * change them, within the world's sharing (a world shared to view stays read-only). An agent's change is marked as
 * its own (Card.by), and nothing is deleted for good: removing a card archives it.
 */

type Args = Record<string, unknown>;
type Answer = { result: unknown; summary: string };

function ready(): void {
  if (worldsState().status !== 'ready') throw new Refused('Worlds are still opening in LiferOS. Try again in a moment.');
}

function worldOf(id: unknown): World {
  ready();
  const w = worldById(clean(id, 80));
  if (!w) throw new Refused('There’s no world with that id here. worlds_list lists them.');
  return w;
}

function cardOf(id: unknown): { card: Card; world: World } {
  ready();
  const card = cardById(clean(id, 80));
  if (!card) throw new Refused('There’s no card with that id here. worlds_list_cards lists a world’s cards.');
  return { card, world: worldOf(card.worldId) };
}

const cardsIn = (worldId: string) => cardsOf(worldId);

function typeBy(world: World, given: unknown): CardType {
  const g = clean(given, 80);
  const t = world.types.find((x) => x.id === g) ?? world.types.find((x) => x.name.toLowerCase() === g.toLowerCase() || x.plural.toLowerCase() === g.toLowerCase());
  if (!t) throw new Refused(`“${g}” isn’t a card type in ${world.name}. Its types: ${world.types.map((x) => x.name).join(', ')}.`);
  return t;
}

function cardByNameOrId(world: World, given: string): Card | undefined {
  const g = given.trim();
  const cards = cardsIn(world.id).filter((c) => !c.archived);
  return cards.find((c) => c.id === g) ?? cards.find((c) => c.name.toLowerCase() === g.toLowerCase()) ?? cards.find((c) => c.aliases.some((a) => a.toLowerCase() === g.toLowerCase()));
}

function mustEdit(world: World, personId: PersonId): void {
  if (!canEditWorld(world, personId)) throw new Refused(`${world.name} is shared with the person to view only, so it can’t be changed.`);
}

/** Property values given by name become the card's values by id; references are matched to cards by name or id. */
function valuesFrom(world: World, typeId: string, given: unknown, current: Card['values'] = {}): Card['values'] {
  if (given === undefined || given === null) return current;
  if (typeof given !== 'object' || Array.isArray(given)) throw new Refused('properties are given by the property’s name: {"Born": "399 AS"}.');
  const defs = propertiesOf(world.types, typeId);
  const next = { ...current };
  for (const [name, raw] of Object.entries(given as Record<string, unknown>)) {
    const def = defs.find((d) => d.name.toLowerCase() === name.toLowerCase() || d.id === name);
    if (!def) throw new Refused(`“${name}” isn’t a property of this card’s type. Its properties: ${defs.map((d) => d.name).join(', ') || 'none'}.`);
    if (raw === '' || raw === null || (Array.isArray(raw) && !raw.length)) {
      delete next[def.id];
      continue;
    }
    next[def.id] = valueFor(world, def, raw);
  }
  return next;
}

function valueFor(world: World, def: PropertyDef, raw: unknown): PropertyValue {
  if (def.kind === 'reference') {
    const names = Array.isArray(raw) ? raw.map(String) : [String(raw)];
    const ids = names.map((n) => {
      const c = cardByNameOrId(world, n);
      if (!c) throw new Refused(`There’s no card called “${n}” in ${world.name} for ${def.name}. Make it first, or check worlds_list_cards.`);
      if (def.refType && !typeAndBelow(world.types, def.refType).has(c.typeId)) throw new Refused(`${def.name} takes ${typeOf(world, def.refType)?.plural ?? 'other cards'}; ${c.name} is a ${typeOf(world, c.typeId)?.name ?? 'card'}.`);
      return c.id;
    });
    return def.many ? ids : ids[0]!;
  }
  if (def.kind === 'number') {
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
    if (!Number.isFinite(n)) throw new Refused(`${def.name} is a number.`);
    return n;
  }
  if (def.kind === 'choice') {
    const picked = (Array.isArray(raw) ? raw : [raw]).map(String);
    for (const p of picked) if (def.options?.length && !def.options.includes(p)) throw new Refused(`${def.name} is one of: ${def.options.join(', ')}.`);
    return def.many ? picked : picked[0]!;
  }
  return clean(raw, 2000);
}

function describe(world: World, c: Card) {
  const type = typeOf(world, c.typeId);
  const text = htmlToText(c.html);
  return {
    id: c.id,
    name: c.name,
    type: type?.name ?? c.typeId,
    ...(c.aliases.length ? { aliases: c.aliases } : {}),
    ...(c.parentId ? { partOf: cardById(c.parentId)?.name ?? c.parentId } : {}),
    ...(text ? { firstLine: text.split('\n').find((l) => l.trim())?.slice(0, 160) } : {}),
    ...(c.archived ? { archived: true } : {}),
    updatedAt: c.updatedAt,
  };
}

export function propertiesShown(world: World, c: Card): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const def of propertiesOf(world.types, c.typeId)) {
    const v = c.values[def.id];
    if (v === undefined) continue;
    out[def.name] = def.kind === 'reference' ? (Array.isArray(v) ? v : [String(v)]).map((id) => cardById(id)?.name ?? id) : v;
  }
  return out;
}

function list(personId: PersonId): Answer {
  ready();
  const worlds = worldsState().worlds;
  return {
    result: worlds.map((w) => ({ id: w.id, name: w.name, genre: w.genre, ...(w.description ? { about: w.description } : {}), ...(w.eras?.length ? { eras: w.eras.map((e) => e.name) } : {}), cards: cardsIn(w.id).filter((c) => !c.archived).length, maps: mapsOf(w.id).length, types: w.types.length, mayChange: canEditWorld(w, personId), yours: w.ownerId === personId })),
    summary: `Listed ${worlds.length} world${worlds.length === 1 ? '' : 's'}`,
  };
}

function listTypes(args: Args): Answer {
  const world = worldOf(args.worldId);
  return {
    result: world.types.map((t) => ({
      id: t.id,
      name: t.name,
      plural: t.plural,
      ...(t.parentId ? { subtypeOf: typeOf(world, t.parentId)?.name } : {}),
      icon: t.icon,
      color: t.color,
      properties: t.properties.map((p) => ({ name: p.name, kind: p.kind, ...(p.options ? { options: p.options } : {}), ...(p.many ? { many: true } : {}), ...(p.refType ? { refType: typeOf(world, p.refType)?.name ?? p.refType } : {}) })),
    })),
    summary: `Read ${world.name}’s card types`,
  };
}

function listCards(args: Args): Answer {
  const world = worldOf(args.worldId);
  let cards = cardsIn(world.id).filter((c) => args.includeArchived === true || !c.archived);
  if (args.type) {
    const ids = typeAndBelow(world.types, typeBy(world, args.type).id);
    cards = cards.filter((c) => ids.has(c.typeId));
  }
  const q = clean(args.search, 200).toLowerCase();
  if (q) cards = cards.filter((c) => c.name.toLowerCase().includes(q) || c.aliases.some((a) => a.toLowerCase().includes(q)) || htmlToText(c.html).toLowerCase().includes(q));
  const limit = Math.min(500, Math.max(1, Number(args.limit) || 100));
  const sorted = [...cards].sort((a, b) => a.name.localeCompare(b.name));
  return { result: { cards: sorted.slice(0, limit).map((c) => describe(world, c)), total: sorted.length }, summary: `Listed ${Math.min(limit, sorted.length)} card${sorted.length === 1 ? '' : 's'} in ${world.name}` };
}

function getCard(args: Args): Answer {
  const { card, world } = cardOf(args.cardId);
  const cards = cardsIn(world.id).filter((c) => !c.archived);
  const index = buildNameIndex(cards);
  const mentioned = mentionsOf(card.id, cards, world.types, index, cardTexts(cards)).slice(0, 30);
  return {
    result: {
      ...describe(world, card),
      properties: propertiesShown(world, card),
      inside: cards.filter((c) => c.parentId === card.id).map((c) => c.name),
      text: htmlToMarkdown(card.html),
      mentionedIn: mentioned.map((m) => ({ card: cardById(m.fromId)?.name ?? m.fromId, cardId: m.fromId, how: m.via === 'property' ? `its ${m.context}` : 'its text', ...(m.via === 'text' && m.context ? { sentence: m.context } : {}) })),
      ...(card.by ? { lastChangedBy: card.by } : {}),
      // Its versions in the world's eras: read here; they're changed by the person on the card's page.
      ...(card.eras && Object.keys(card.eras).length
        ? {
            inEras: Object.fromEntries(
              Object.entries(card.eras).map(([eraId, v]) => [
                world.eras?.find((e) => e.id === eraId)?.name ?? eraId,
                { ...(v.name ? { name: v.name } : {}), ...(v.html !== undefined ? { text: htmlToMarkdown(v.html) } : {}), ...(v.gone ? { notThere: true } : {}) },
              ]),
            ),
          }
        : {}),
    },
    summary: `Read ${card.name}`,
  };
}

function parentFor(world: World, given: unknown): string | undefined {
  const g = clean(given, 120);
  if (!g) return undefined;
  const c = cardByNameOrId(world, g);
  if (!c) throw new Refused(`There’s no card called “${g}” in ${world.name} to be part of.`);
  return c.id;
}

async function createCard(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const world = worldOf(args.worldId);
  mustEdit(world, personId);
  const type = typeBy(world, args.type);
  const name = clean(args.name, 120);
  if (!name) throw new Refused('A card needs a name.');
  const aliases = Array.isArray(args.aliases) ? args.aliases.map((a) => clean(a, 80)).filter(Boolean) : suggestedAliases(name, type.icon === 'user' || /character|person/i.test(type.name));
  const text = clean(args.text, 200_000);
  const card = await saveCard(
    {
      id: newId('card'),
      worldId: world.id,
      name,
      typeId: type.id,
      aliases,
      html: text ? markdownToHtml(text) : (type.template ?? ''),
      values: valuesFrom(world, type.id, args.properties),
      parentId: args.partOf !== undefined ? parentFor(world, args.partOf) : undefined,
    },
    { by },
  );
  return { result: { id: card.id, name: card.name, type: type.name }, summary: `Made ${card.name} (${type.name}) in ${world.name}` };
}

async function updateCard(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { card, world } = cardOf(args.cardId);
  mustEdit(world, personId);
  const typeId = args.type !== undefined ? typeBy(world, args.type).id : card.typeId;
  let html = card.html;
  if (args.text !== undefined) html = markdownToHtml(clean(args.text, 200_000));
  if (args.appendText !== undefined && clean(args.appendText, 50_000)) html += markdownToHtml(clean(args.appendText, 50_000));
  const next = await saveCard(
    {
      ...card,
      typeId,
      ...(args.name !== undefined && clean(args.name, 120) ? { name: clean(args.name, 120) } : {}),
      ...(Array.isArray(args.aliases) ? { aliases: args.aliases.map((a) => clean(a, 80)).filter(Boolean) } : {}),
      html,
      values: valuesFrom(world, typeId, args.properties, card.values),
      ...(args.partOf !== undefined ? { parentId: parentFor(world, args.partOf) } : {}),
    },
    { by },
  );
  return { result: { id: next.id, name: next.name }, summary: `Changed ${next.name}` };
}

async function archive(personId: PersonId, args: Args, by: string): Promise<Answer> {
  const { card, world } = cardOf(args.cardId);
  mustEdit(world, personId);
  const archived = args.archived !== false;
  await archiveCard(card.id, archived, { by });
  return { result: { id: card.id, archived }, summary: `${archived ? 'Archived' : 'Brought back'} ${card.name}` };
}

async function saveType(personId: PersonId, args: Args): Promise<Answer> {
  const world = worldOf(args.worldId);
  mustEdit(world, personId);
  const name = clean(args.name, 40);
  if (!name) throw new Refused('A type needs a name.');
  const was = args.typeId ? world.types.find((t) => t.id === clean(args.typeId, 80)) : world.types.find((t) => t.name.toLowerCase() === name.toLowerCase());
  if (args.typeId && !was) throw new Refused('There’s no type with that id in this world. worlds_list_types lists them.');
  const parentGiven = args.parentType !== undefined ? clean(args.parentType, 80) : undefined;
  const parentId = parentGiven === undefined ? was?.parentId : parentGiven ? typeBy(world, parentGiven).id : undefined;
  let properties = was?.properties ?? [];
  if (Array.isArray(args.properties)) {
    properties = args.properties.map((raw) => {
      const p = raw as Record<string, unknown>;
      const pname = clean(p.name, 60);
      if (!pname) throw new Refused('Every property needs a name.');
      const kept = was?.properties.find((x) => x.name.toLowerCase() === pname.toLowerCase());
      const kind = (['text', 'number', 'date', 'choice', 'reference'].includes(String(p.kind)) ? String(p.kind) : kept?.kind ?? 'text') as PropertyDef['kind'];
      return {
        id: kept?.id ?? newId('p'),
        name: pname,
        kind,
        ...(kind === 'choice' ? { options: Array.isArray(p.options) ? p.options.map((o) => clean(o, 60)).filter(Boolean) : (kept?.options ?? []) } : {}),
        ...((kind === 'choice' || kind === 'reference') && (p.many ?? kept?.many) ? { many: true } : {}),
        ...(kind === 'reference' && (p.refType || kept?.refType) ? { refType: p.refType ? typeBy(world, p.refType).id : kept!.refType } : {}),
      };
    });
  }
  const type = cleanType({
    id: was?.id ?? newId('t'),
    name,
    plural: clean(args.plural, 40) || was?.plural || `${name}s`,
    icon: args.icon ?? was?.icon ?? 'sparkles',
    color: args.color ?? was?.color ?? 'grey',
    parentId,
    properties,
    template: was?.template,
  });
  if (!type) throw new Refused('That type couldn’t be saved.');
  await saveWorld({ ...world, types: was ? world.types.map((t) => (t.id === was.id ? type : t)) : [...world.types, type] });
  return { result: { id: type.id, name: type.name, properties: type.properties.map((p) => p.name) }, summary: `${was ? 'Changed' : 'Added'} the type ${type.name} in ${world.name}` };
}

/** Runs one of Worlds' tools (its rights are checked by the caller, mayUse). */
export async function runWorldsTool(personId: PersonId, people: People, job: ConnectorJob): Promise<Answer> {
  const args = job.args ?? {};
  const forWhom = firstName(people[personId]?.name ?? 'you');
  const by = `${job.agent?.name || 'An agent'} (for ${forWhom})`;
  switch (job.tool) {
    case 'worlds_list':
      return list(personId);
    case 'worlds_list_types':
      return listTypes(args);
    case 'worlds_list_cards':
      return listCards(args);
    case 'worlds_get_card':
      return getCard(args);
    case 'worlds_create_card':
      return createCard(personId, args, by);
    case 'worlds_update_card':
      return updateCard(personId, args, by);
    case 'worlds_archive_card':
      return archive(personId, args, by);
    case 'worlds_save_type':
      return saveType(personId, args);
    default:
      if (MAP_TOOLS.has(job.tool)) return runMapTool(personId, job.tool, args, by);
      if (HISTORY_TOOLS.has(job.tool)) return runHistoryTool(personId, job.tool, args, by);
      if (WRITING_TOOLS.has(job.tool)) return runWritingTool(personId, job.tool, args, by, job.agent?.name || 'An agent');
      if (CANVAS_TOOLS.has(job.tool)) return runCanvasTool(personId, job.tool, args, by);
      if (SITE_TOOLS.has(job.tool)) return runSiteTool(personId, job.tool, args);
      if (LANGUAGE_TOOLS.has(job.tool)) return runLanguageTool(personId, job.tool, args, by);
      if (PAINT_TOOLS.has(job.tool)) return runPaintTool(personId, job.tool, args, by);
      if (DECOR_TOOLS.has(job.tool)) return runDecorTool(personId, job.tool, args, by);
      if (COMMENT_TOOLS.has(job.tool)) return runCommentTool(personId, job.tool, args, by);
      if (JOURNEY_TOOLS.has(job.tool)) return runJourneyTool(personId, job.tool, args, by);
      if (CITY_TOOLS.has(job.tool)) return runCityTool(personId, job.tool, args, by);
      if (SPACE_TOOLS.has(job.tool)) return runSpaceTool(personId, job.tool, args, by);
      if (ROUTE_TOOLS.has(job.tool)) return runRouteTool(personId, job.tool, args, by);
      if (NATION_TOOLS.has(job.tool)) return runNationTool(personId, job.tool, args, by);
      if (FLOOR_TOOLS.has(job.tool)) return runFloorTool(personId, job.tool, args, by);
      throw new Refused(`LiferOS doesn’t know ${job.tool}.`);
  }
}
