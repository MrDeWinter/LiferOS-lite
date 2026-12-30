/**
 * A world as a module in a page: a block in an ordinary page that shows one of the person's worlds, live
 * (every change to the world shows in the page at once), presented one of several ways. Pure: what a module holds,
 * its words for exports and agents, and its Markdown form `![label](worldmodule:<world>/<show>[/<item>][?…])`.
 */

export const MODULE_SHOWS = ['overview', 'cards', 'card', 'map', 'timeline', 'tree', 'graph', 'story'] as const;
export type ModuleShow = (typeof MODULE_SHOWS)[number];

/** What each presentation needs chosen: one card, map, timeline, tree or story. */
export type ModuleItemKind = 'card' | 'map' | 'timeline' | 'tree' | 'story';

export const SHOWS: Record<ModuleShow, { name: string; says: string; item?: ModuleItemKind }> = {
  overview: { name: 'The world at a glance', says: 'Its name and line, what it holds, and its cards by type.' },
  cards: { name: 'Its cards', says: 'Its cards as a gallery, all of them or one type.' },
  card: { name: 'One card', says: 'A card with its picture, facts and text.', item: 'card' },
  map: { name: 'A map', says: 'A map to move about, with its places, what’s inside things and the maps they lead into.', item: 'map' },
  timeline: { name: 'A timeline', says: 'One of its timelines, its events and ages.', item: 'timeline' },
  tree: { name: 'Relations', says: 'One of its relation trees.', item: 'tree' },
  graph: { name: 'The world graph', says: 'Its cards and how they’re linked.' },
  story: { name: 'A story', says: 'A story’s cover, blurb and chapters, read in place.', item: 'story' },
};

export const MODULE_SIZES = ['small', 'medium', 'tall'] as const;
export type ModuleSize = (typeof MODULE_SIZES)[number];
export const SIZE_NAMES: Record<ModuleSize, string> = { small: 'Small', medium: 'Medium', tall: 'Tall' };
/** How tall drawn presentations are, in pixels (maps, timelines, trees, the graph). */
export const SIZE_HEIGHT: Record<ModuleSize, number> = { small: 300, medium: 440, tall: 640 };

export interface WorldModule {
  world: string;
  show: ModuleShow;
  /** The card, map, timeline, tree or story it shows (for the presentations that need one). */
  item?: string;
  /** Its cards of one type only (the gallery). */
  type?: string;
  size: ModuleSize;
  /** Seen in one of the world's eras; unset is as it always is. */
  era?: string;
  /** What it was when put in, for exports, agents and anyone who can't open the world: "Test: the map Malmö". */
  label: string;
}

export const MODULE_LIMITS = { id: 80, label: 160 } as const;

const ID = /^[A-Za-z0-9_-]{1,80}$/;
const idOr = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : undefined);

/** A module as it may be kept: unknown presentations and sizes fall back, ids are checked, the label cut to length. */
export function cleanModule(raw: Partial<Record<keyof WorldModule, unknown>> | null | undefined): WorldModule | null {
  if (!raw) return null;
  const world = idOr(raw.world);
  if (!world) return null;
  const show = MODULE_SHOWS.includes(raw.show as ModuleShow) ? (raw.show as ModuleShow) : 'overview';
  const item = SHOWS[show].item ? idOr(raw.item) : undefined;
  const type = show === 'cards' ? idOr(raw.type) : undefined;
  const size = MODULE_SIZES.includes(raw.size as ModuleSize) ? (raw.size as ModuleSize) : 'medium';
  const era = idOr(raw.era);
  const label = typeof raw.label === 'string' ? raw.label.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MODULE_LIMITS.label) : '';
  return { world, show, ...(item ? { item } : {}), ...(type ? { type } : {}), size, ...(era ? { era } : {}), label };
}

/** Words for a module: "Test: the map Malmö", "Test: its Characters", "Test at a glance". */
export function moduleLabel(m: Pick<WorldModule, 'show'>, names: { world: string; item?: string; type?: string }): string {
  const w = names.world || 'A world';
  switch (m.show) {
    case 'overview':
      return `${w} at a glance`;
    case 'cards':
      return names.type ? `${w}: its ${names.type}` : `${w}: its cards`;
    case 'card':
      return `${w}: ${names.item ?? 'a card'}`;
    case 'map':
      return `${w}: the map ${names.item ?? ''}`.trim();
    case 'timeline':
      return `${w}: the timeline ${names.item ?? ''}`.trim();
    case 'tree':
      return `${w}: the relations ${names.item ?? ''}`.trim();
    case 'graph':
      return `${w}: the world graph`;
    case 'story':
      return `${w}: the story ${names.item ?? ''}`.trim();
  }
}

/** The address agents read and write a module as: `worldmodule:<world>/<show>[/<item>][?type=…&size=…&era=…]`. */
export function moduleHref(m: WorldModule): string {
  const q = new URLSearchParams();
  if (m.type) q.set('type', m.type);
  if (m.size !== 'medium') q.set('size', m.size);
  if (m.era) q.set('era', m.era);
  const query = q.toString();
  return `worldmodule:${m.world}/${m.show}${m.item ? `/${m.item}` : ''}${query ? `?${query}` : ''}`;
}

/** A module from its address and words (an agent's Markdown), or null when the address isn't one. */
export function parseModuleHref(href: string, label = ''): WorldModule | null {
  const m = /^worldmodule:([A-Za-z0-9_-]{1,80})\/([a-z]+)(?:\/([A-Za-z0-9_-]{1,80}))?(?:\?(.*))?$/.exec(href.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[4] ?? '');
  if (!MODULE_SHOWS.includes(m[2] as ModuleShow)) return null;
  return cleanModule({ world: m[1], show: m[2], item: m[3], type: q.get('type') ?? undefined, size: q.get('size') ?? undefined, era: q.get('era') ?? undefined, label });
}

/** The block's attributes in a page's HTML (`<div data-world-module="<world>" data-show=…>`), and back. */
export const MODULE_ATTRS = { world: 'data-world-module', show: 'data-show', item: 'data-item', type: 'data-type', size: 'data-size', era: 'data-era', label: 'data-label' } as const;

export function moduleFromAttributes(get: (name: string) => string | null): WorldModule | null {
  return cleanModule({ world: get(MODULE_ATTRS.world), show: get(MODULE_ATTRS.show), item: get(MODULE_ATTRS.item) ?? undefined, type: get(MODULE_ATTRS.type) ?? undefined, size: get(MODULE_ATTRS.size) ?? undefined, era: get(MODULE_ATTRS.era) ?? undefined, label: get(MODULE_ATTRS.label) ?? '' });
}

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** A module as page HTML, with its words inside so exports (Word, Markdown, text) and search still read it. */
export function moduleHtml(m: WorldModule): string {
  const attrs = [
    `${MODULE_ATTRS.world}="${escAttr(m.world)}"`,
    `${MODULE_ATTRS.show}="${m.show}"`,
    m.item ? `${MODULE_ATTRS.item}="${escAttr(m.item)}"` : '',
    m.type ? `${MODULE_ATTRS.type}="${escAttr(m.type)}"` : '',
    `${MODULE_ATTRS.size}="${m.size}"`,
    m.era ? `${MODULE_ATTRS.era}="${escAttr(m.era)}"` : '',
    `${MODULE_ATTRS.label}="${escAttr(m.label)}"`,
  ].filter(Boolean);
  return `<div ${attrs.join(' ')}>${escText(moduleWords(m))}</div>`;
}

/** The words a module leaves in exports and plain text. */
export const moduleWords = (m: Pick<WorldModule, 'label'>) => `🌍 ${m.label || 'A world from Worlds'}`;
