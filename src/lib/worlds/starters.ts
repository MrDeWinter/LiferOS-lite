import type { CardType, PropertyDef } from './model';

/**
 * The card types a new world starts with, by genre (written for LiferOS; nothing of vvd's lists). The author changes
 * them freely in World settings → Types. Ids are fixed per starter so a template's references find their types.
 */

export const GENRES = [
  { id: 'fantasy', label: 'Fantasy' },
  { id: 'science-fiction', label: 'Science fiction' },
  { id: 'contemporary', label: 'Contemporary' },
  { id: 'historical', label: 'Historical' },
  { id: 'world-wars', label: 'The world wars (1914–1945)' },
  { id: 'blank', label: 'Start blank' },
] as const;
export type GenreId = (typeof GENRES)[number]['id'];

const text = (id: string, name: string): PropertyDef => ({ id, name, kind: 'text' });
const ref = (id: string, name: string, refType: string, many = false): PropertyDef => ({ id, name, kind: 'reference', refType, ...(many ? { many: true } : {}) });
const choice = (id: string, name: string, options: string[]): PropertyDef => ({ id, name, kind: 'choice', options });
const date = (id: string, name: string): PropertyDef => ({ id, name, kind: 'date' });

const section = (title: string, prompt: string) => `<h3>${title}</h3><p>${prompt}</p>`;

const CHARACTERS: CardType = {
  id: 't-character',
  name: 'Character',
  plural: 'Characters',
  icon: 'user',
  color: 'indigo',
  properties: [text('p-role', 'Role'), date('p-born', 'Born'), ref('p-from', 'From', 't-place'), ref('p-family', 'Family', 't-character', true), choice('p-status', 'Status', ['Alive', 'Dead', 'Missing', 'Unknown']), text('p-wants', 'Wants')],
  template: section('Who they are', 'How they look, sound and carry themselves.') + section('What they want', 'And what stands in the way.') + section('History', 'Where they come from.'),
};
const PLACES: CardType = {
  id: 't-place',
  name: 'Place',
  plural: 'Places',
  icon: 'map-pin',
  color: 'cyan',
  properties: [text('p-kind', 'Kind'), ref('p-in', 'In', 't-place'), ref('p-ruled', 'Ruled by', 't-group')],
  template: section('What it’s like', 'What you see, hear and smell arriving.') + section('Who lives here', 'And who doesn’t, any more.'),
};
const GROUPS: CardType = {
  id: 't-group',
  name: 'Group',
  plural: 'Groups',
  icon: 'shield',
  color: 'amber',
  properties: [text('p-kind', 'Kind'), ref('p-led', 'Led by', 't-character'), ref('p-based', 'Based in', 't-place')],
  template: section('What they’re for', 'What they say they want, and what they really want.'),
};
const THINGS: CardType = {
  id: 't-thing',
  name: 'Thing',
  plural: 'Things',
  icon: 'gem',
  color: 'emerald',
  properties: [text('p-kind', 'Kind'), ref('p-owner', 'Kept by', 't-character'), ref('p-where', 'Where', 't-place')],
};
const EVENTS: CardType = {
  id: 't-event',
  name: 'Event',
  plural: 'Events',
  icon: 'calendar',
  color: 'rose',
  properties: [date('p-when', 'When'), ref('p-where', 'Where', 't-place'), ref('p-who', 'Who', 't-character', true)],
  template: section('What happened', '') + section('What came of it', ''),
};
const IDEAS: CardType = { id: 't-idea', name: 'Idea', plural: 'Ideas', icon: 'sparkles', color: 'purple', properties: [text('p-kind', 'Kind')] };

const sub = (parent: CardType, id: string, name: string, plural: string, icon: CardType['icon'] = parent.icon): CardType => ({ id, name, plural, icon, color: parent.color, parentId: parent.id, properties: [] });

/** A genre's types, with references to a type the genre doesn't have taken out. */
export function starterTypes(genre: string): CardType[] {
  const types = genreTypes(genre);
  const ids = new Set(types.map((t) => t.id));
  return types.map((t) => ({ ...t, properties: t.properties.filter((p) => p.kind !== 'reference' || (p.refType !== undefined && ids.has(p.refType))) }));
}

function genreTypes(genre: string): CardType[] {
  const copy = (t: CardType): CardType => JSON.parse(JSON.stringify(t)) as CardType;
  switch (genre) {
    case 'blank':
      return [copy(CHARACTERS), copy(PLACES)];
    case 'fantasy':
      return [
        copy(CHARACTERS),
        copy(PLACES),
        sub(PLACES, 't-realm', 'Realm', 'Realms', 'crown'),
        sub(PLACES, 't-settlement', 'Settlement', 'Settlements', 'castle'),
        copy(GROUPS),
        { ...copy(THINGS), plural: 'Things and relics' },
        { id: 't-creature', name: 'Creature', plural: 'Creatures', icon: 'paw', color: 'blue', properties: [text('p-kind', 'Kind'), ref('p-where', 'Found in', 't-place', true)] },
        { id: 't-magic', name: 'Magic', plural: 'Magic', icon: 'sparkles', color: 'purple', properties: [text('p-cost', 'What it costs'), text('p-who', 'Who can use it')] },
        copy(EVENTS),
      ];
    case 'science-fiction':
      return [
        copy(CHARACTERS),
        { ...copy(PLACES), icon: 'globe' },
        sub(PLACES, 't-planet', 'Planet', 'Planets', 'globe'),
        sub(PLACES, 't-station', 'Station', 'Stations', 'building'),
        { ...copy(GROUPS), name: 'Faction', plural: 'Factions', icon: 'flag' },
        { id: 't-tech', name: 'Technology', plural: 'Technology', icon: 'cpu', color: 'emerald', properties: [text('p-does', 'What it does'), ref('p-made', 'Made by', 't-group')] },
        { id: 't-ship', name: 'Ship', plural: 'Ships', icon: 'rocket', color: 'blue', properties: [text('p-class', 'Class'), ref('p-crew', 'Crew', 't-character', true)] },
        copy(EVENTS),
      ];
    case 'historical':
      return [copy(CHARACTERS), copy(PLACES), copy(GROUPS), { ...copy(THINGS), name: 'Source', plural: 'Sources', icon: 'scroll', properties: [text('p-author', 'Written by'), date('p-date', 'Date')] }, copy(EVENTS)];
    case 'world-wars':
      return [
        copy(CHARACTERS),
        copy(PLACES),
        sub(PLACES, 't-nation', 'Nation', 'Nations', 'flag'),
        sub(PLACES, 't-front', 'Front', 'Fronts', 'swords'),
        { ...copy(GROUPS), name: 'Unit', plural: 'Units and forces', icon: 'shield' },
        { ...copy(THINGS), name: 'Equipment', plural: 'Equipment', icon: 'gem' },
        { ...copy(THINGS), id: 't-source', name: 'Source', plural: 'Letters and sources', icon: 'scroll', properties: [text('p-author', 'Written by'), date('p-date', 'Date')] },
        { ...copy(EVENTS), name: 'Event', plural: 'Battles and events' },
      ];
    case 'contemporary':
    default:
      return [copy(CHARACTERS), copy(PLACES), { ...copy(GROUPS), name: 'Organisation', plural: 'Organisations', icon: 'building' }, copy(THINGS), copy(EVENTS), copy(IDEAS)];
  }
}
