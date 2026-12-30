/**
 * Published sites: a world read by people outside LiferOS. Pure: a site's
 * settings (one world_items row of kind `site`, synced like the rest of the world), the address rules, and the
 * snapshot readers get, made from the world as it is when the author publishes. The snapshot is a copy: the world's
 * own rows are never opened to anyone (the website reads only the snapshot, through world_site_open).
 *
 * What never reaches a reader: anything hidden as a spoiler, cards kept out of sites (`Card.secret`) or left out of
 * this site, archived cards, the drafts readers aren't given, notes, who made what, members, and the password (whose
 * hash lives in its own table). Pins, events and people of cards that aren't published lose the card (or go).
 */

import { pinAssetOf } from './space';
import { cleanCalendar, dateName, DEFAULT_CALENDAR, toHours, type WorldCalendar } from './calendar';
import { TYPE_COLORS, TYPE_ICONS, topTypeOf, propertiesOf, type Card, type CardType, type TypeColor, type TypeIcon, type World } from './model';
import { buildNameIndex, findNames, htmlToText, type NameIndex } from './names';
import { eventName, type Timeline } from './timelines';
import { kindOf, type RelationTree } from './trees';
import { chapterHeads, chaptersOf, countWords, type Chapter, type Story } from './writing';
import { pointMap, ringOf, type WorldMap } from './maps';
import { bordersMarkup, regionsAsDrawn } from './nations';
import { forReaders, seal, type Sealed } from './inside';
import { laneMarkup, curvedLabelMarkup, decorationMarkup, decorationNameMarkup, furnitureMarkup, gridMarkup, journeysMarkup, labelPathD, legendItems, STYLE_FILTER, styleMarkup, wrapCopies } from './mapOverlay';
import { journeysDrawnOn, type Journey } from './journeys';

// ---- A site's settings ------------------------------------------------------------------------------------------------

export const SITE_LAYOUTS = ['clean', 'encyclopedia', 'atlas', 'terminal'] as const;
export type SiteLayout = (typeof SITE_LAYOUTS)[number];
export const LAYOUT_NAMES: Record<SiteLayout, { name: string; says: string }> = {
  clean: { name: 'Clean', says: 'A cover with the world’s name, the cards you feature, then every card by type.' },
  encyclopedia: { name: 'Encyclopedia', says: 'Contents down the side and a box of facts on every card.' },
  atlas: { name: 'Atlas', says: 'Opens on a map: readers click the pins to reach the places, and go into maps inside maps.' },
  terminal: { name: 'Terminal', says: 'Green type on black, for worlds of ships and machines.' },
};
export const SITE_FONTS = ['serif', 'sans', 'mono'] as const;
export type SiteFont = (typeof SITE_FONTS)[number];
export const SITE_SCHEMES = ['light', 'dark', 'auto'] as const;
export type SiteScheme = (typeof SITE_SCHEMES)[number];

export interface SiteStoryChoice {
  storyId: string;
  /** Its chapters readers get, in the story's order; 'all' follows the story as it grows. */
  chapters: 'all' | string[];
}

export interface WorldSite {
  id: string;
  worldId: string;
  kind: 'site';
  /** What readers see as its title ("The Shattered Coast wiki"). */
  name: string;
  /** Its address: <website>/w/<address>. */
  address: string;
  layout: SiteLayout;
  hue: number;
  font: SiteFont;
  scheme: SiteScheme;
  /** A line under the title, and a few paragraphs on its front page (plain text). */
  tagline: string;
  intro: string;
  /** Which top types' cards are in it (null: every type). */
  types: string[] | null;
  /** Cards left out of this site (Card.secret keeps a card out of every site). */
  leaveOut: string[];
  maps: string[];
  timelines: string[];
  trees: string[];
  stories: SiteStoryChoice[];
  /** Cards shown first on its front page. */
  featured: string[];
  /** The map an Atlas opens on (else its first). */
  atlasMapId?: string;
  /** How a story opens for readers: as text, or played a passage at a time with its sound. */
  reading: 'read' | 'play';
  /** Journeys left off its maps (Stage 22; drawn unless this is set). Only journeys of cards in the site, or of no card, are drawn. */
  noJourneys?: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const SITE_LIMITS = { name: 120, tagline: 200, intro: 4000, list: 2000, address: 48 } as const;
/** The most a snapshot may be (the database keeps 4 MB a row; pictures are files beside it). */
export const SNAPSHOT_MAX_CHARS = 3_500_000;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const ids = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter(isId))].slice(0, SITE_LIMITS.list);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => ((list as readonly string[]).includes(String(v)) ? (v as T) : fallback);

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '');

/** An address as readers type it: lower-case letters, digits and dashes, 3 to 48 long, starting and ending with a letter or digit. */
export function cleanAddress(given: string): string {
  return plain(given)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SITE_LIMITS.address)
    .replace(/-+$/g, '');
}
export const addressOk = (a: string) => /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/.test(a);
/** Addresses LiferOS's website keeps for itself. */
export const RESERVED_ADDRESSES = new Set(['www', 'api', 'admin', 'liferos', 'assets', 'login', 'help', 'about', 'new', 'preview']);

export function cleanSite(raw: unknown): WorldSite | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, SITE_LIMITS.name).trim();
  if (!isId(r.id) || !isId(r.worldId) || !name) return null;
  const now = new Date().toISOString();
  const address = cleanAddress(str(r.address, 120)) || cleanAddress(name);
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'site',
    name,
    address,
    layout: oneOf(r.layout, SITE_LAYOUTS, 'clean'),
    hue: typeof r.hue === 'number' && Number.isFinite(r.hue) ? Math.round(((r.hue % 360) + 360) % 360) : 220,
    font: oneOf(r.font, SITE_FONTS, 'serif'),
    scheme: oneOf(r.scheme, SITE_SCHEMES, 'auto'),
    tagline: str(r.tagline, SITE_LIMITS.tagline).trim(),
    intro: str(r.intro, SITE_LIMITS.intro).trim(),
    types: Array.isArray(r.types) ? ids(r.types) : null,
    leaveOut: ids(r.leaveOut),
    maps: ids(r.maps),
    timelines: ids(r.timelines),
    trees: ids(r.trees),
    stories: (Array.isArray(r.stories) ? r.stories : [])
      .map((s) => s as Record<string, unknown>)
      .filter((s) => isId(s?.storyId))
      .map((s) => ({ storyId: s.storyId as string, chapters: s.chapters === 'all' ? ('all' as const) : ids(s.chapters) }))
      .slice(0, 100),
    featured: ids(r.featured).slice(0, 24),
    ...(isId(r.atlasMapId) ? { atlasMapId: r.atlasMapId } : {}),
    reading: r.reading === 'play' ? 'play' : 'read',
    ...(r.noJourneys === true ? { noJourneys: true } : {}),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

/** A first site for a world: every card, map, timeline and tree; no stories until the author picks them. */
export function newSite(input: { id: string; world: Pick<World, 'id' | 'name' | 'description' | 'hue'>; maps: string[]; timelines: string[]; trees: string[]; by: string; at: string; forGroup?: string }): WorldSite {
  const name = input.forGroup ? `${input.world.name} for ${input.forGroup}` : `${input.world.name}`;
  return {
    id: input.id,
    worldId: input.world.id,
    kind: 'site',
    name,
    address: cleanAddress(name) || 'world',
    layout: 'clean',
    hue: input.world.hue,
    font: 'serif',
    scheme: 'auto',
    tagline: input.world.description.slice(0, SITE_LIMITS.tagline),
    intro: '',
    types: null,
    leaveOut: [],
    maps: input.maps,
    timelines: input.timelines,
    trees: input.trees,
    stories: [],
    featured: [],
    reading: 'read',
    createdAt: input.at,
    createdBy: input.by,
    updatedAt: input.at,
    updatedBy: input.by,
  };
}

// ---- The snapshot ----------------------------------------------------------------------------------------------------

export interface SnapFact {
  label: string;
  text: string;
  /** Cards it names that are in the site. */
  links?: { id: string; name: string }[];
}
export interface SnapCard {
  id: string;
  name: string;
  aliases: string[];
  typeId: string;
  /** A file reference (snapshot.files). */
  picture?: string;
  facts: SnapFact[];
  html: string;
  /** A line about it for lists and previews. */
  summary: string;
  parentId?: string;
  childIds: string[];
}
export interface SnapType {
  id: string;
  name: string;
  plural: string;
  icon: TypeIcon;
  color: TypeColor;
  parentId?: string;
}
export interface SnapMap {
  id: string;
  name: string;
  picture: string;
  width: number;
  height: number;
  /** `ownAsset`: an author's own asset as the pin's look, one of the site's files. */
  pins: { x: number; y: number; cardId?: string; name?: string; mapId?: string; color?: TypeColor; icon?: TypeIcon; asset?: string; assetFill?: string; ownAsset?: string; url?: string }[];
  regions: { ring: [number, number][]; fill: string; pattern: string; opacity: number; label?: { text: string; x: number; y: number; size: number; color: string; outline: string; font: string }; cardId?: string; mapId?: string; url?: string }[];
  labels: { x: number; y: number; text: string; size: number; color: string; outline: string; font: string; rotation: number; url?: string }[];
  /** Placed assets with a card, a map, what's inside or a link behind them: where a click opens it. */
  spots?: SnapSpot[];
  /** Stage 10, as SVG markup made by LiferOS (mapOverlay.ts): the picture's style as a CSS filter, then over it its tint and grid (`back`), the decorations and curved labels (`under`, drawn before the labels), and the map maker's furniture (`over`). */
  filter?: string;
  back?: string;
  under?: string;
  over?: string;
  /** A whole planet that wraps east to west: the reader draws it again a picture's width east and west. */
  wrap?: true;
  /** A storey of a building: its storeys share `building`, so readers get the floors together. */
  floor?: { building: string; storey: number };
}
/** What readers may have of what's inside: hidden things left out, pictures as the site's files. */
export interface SnapInside {
  kind: string;
  title: string;
  text?: string;
  cardId?: string;
  picture?: string;
  /** In a locked thing: its picture inside what's sealed, never one of the site's files. */
  pictureData?: string;
  /** Before sealing only: the world file a locked thing's picture is read from. */
  pictureFile?: string;
  blurred?: true;
}
export interface SnapSpot {
  x: number;
  y: number;
  r: number;
  cardId?: string;
  mapId?: string;
  name?: string;
  url?: string;
  inside?: SnapInside[];
  /** What's inside, sealed with its word (inside.ts's `seal`), and the hint readers are given. */
  locked?: { sealed: Sealed; hint?: string };
  /** Before sealing only: never published (`sealLocked` takes it off). */
  toSeal?: { word: string; inside: SnapInside[] };
}

export interface SnapTimeline {
  id: string;
  name: string;
  lanes: { id: string; name: string }[];
  events: { id: string; laneId: string; when: string; order: number; name: string; cardIds: string[]; description?: string; color?: TypeColor }[];
  ages: { id: string; name: string; from: string; to: string; start: number; end: number; color: TypeColor; cardIds: string[]; description?: string }[];
}
export interface SnapTree {
  id: string;
  name: string;
  versions: { name: string; nodes: { id: string; x: number; y: number; cardId?: string; name: string; deceased?: boolean }[]; ties: { from: string; to: string; says: string; shape: 'partner' | 'down' | 'side'; style: string }[] }[];
}
export interface SnapChapter {
  id: string;
  head: string;
  title: string;
  html: string;
  words: number;
  sound?: { file: string; loop: boolean; volume: number };
}
export interface SnapStory {
  id: string;
  name: string;
  blurb?: string;
  cover?: string;
  font?: string;
  chapters: SnapChapter[];
}
export interface SiteSnapshot {
  v: 1;
  site: { name: string; address: string; layout: SiteLayout; hue: number; font: SiteFont; scheme: SiteScheme; tagline: string; intro: string; featured: string[]; atlasMapId?: string; reading: 'read' | 'play' };
  world: { name: string; description: string };
  types: SnapType[];
  cards: SnapCard[];
  maps: SnapMap[];
  timelines: SnapTimeline[];
  trees: SnapTree[];
  stories: SnapStory[];
  /**
   * Its pictures and sounds by reference: where readers get each (a path in the world-sites bucket once published,
   * an address on this computer in a preview). Filled in by whoever makes the snapshot ready (publish.ts).
   */
  files: Record<string, string>;
  publishedAt: string;
}

/** A file the snapshot needs: a world file (a map's picture, a chapter's sound) or a picture kept in an item. */
export interface SnapshotFile {
  ref: string;
  from: { fileId: string } | { dataUrl: string };
  kind: 'map' | 'picture' | 'sound';
}

export interface WorldContent {
  world: World;
  cards: Card[];
  maps: WorldMap[];
  timelines: Timeline[];
  trees: RelationTree[];
  stories: Story[];
  chapters: Chapter[];
  /** Journeys, drawn on the site's maps. */
  journeys?: Journey[];
}

/** Which cards a site carries. */
export function siteCards(site: Pick<WorldSite, 'types' | 'leaveOut'>, world: Pick<World, 'types'>, cards: Card[]): Card[] {
  const out = new Set(site.leaveOut);
  const tops = site.types ? new Set(site.types) : null;
  return cards.filter((c) => !c.archived && !c.secret && !out.has(c.id) && (!tops || tops.has(topTypeOf(world.types, c.typeId)?.id ?? c.typeId)));
}

/** A story's chapters a site carries, in order. */
export function siteChapters(choice: SiteStoryChoice, story: Story, chapters: Chapter[]): Chapter[] {
  const all = chaptersOf(story, chapters);
  if (choice.chapters === 'all') return all;
  const pick = new Set(choice.chapters);
  return all.filter((c) => pick.has(c.id));
}

// ---- Text for readers -----------------------------------------------------------------------------------------------

const ALLOWED = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'blockquote', 'ul', 'ol', 'li', 'br', 'hr', 'code', 'pre', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'span', 'a', 'img', 'div', 'sup', 'sub', 'mark']);
const VOID = new Set(['br', 'hr', 'img']);
const ATTR = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function attrsOf(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const inner = tag.replace(/^<\s*\/?\s*[a-zA-Z0-9]+/, '').replace(/\/?>$/, '');
  let m: RegExpExecArray | null;
  ATTR.lastIndex = 0;
  while ((m = ATTR.exec(inner))) out[m[1]!.toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  return out;
}
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface ReaderContext {
  /** Cards in the site, by id. */
  cards: ReadonlySet<string>;
  /** Names of the site's cards, for linking them where they're written. */
  index: NameIndex;
  /** The card or chapter this text belongs to (a card never links itself). */
  selfId?: string;
  /** Names kept plain here ("Don't link here"). */
  unlinked?: readonly string[];
  /** Maps, timelines and trees in the site (blocks of others are left out). */
  blocks: { map: ReadonlySet<string>; timeline: ReadonlySet<string>; tree: ReadonlySet<string> };
  /** Pictures kept in the text become files of the snapshot (so a page's text stays small). */
  onPicture?: (dataUrl: string) => string;
  /** A card's name in the site (a conversation's speakers). */
  nameOf?: (cardId: string) => string | undefined;
}

/**
 * A card's or chapter's HTML as readers get it: hidden spoilers taken out, blurred ones marked, links to cards in the
 * site as links and the rest as plain words, each card's first mention linked where it's written, blocks of maps,
 * timelines and trees kept only when the site has them, and nothing but plain tags and attributes kept.
 */
export function readerHtml(html: string, ctx: ReaderContext): string {
  const out: string[] = [];
  const stack: { tag: string; close: string; link?: boolean; hide?: boolean }[] = [];
  let hiding = 0;
  let inLink = 0;
  const linked = new Set<string>(ctx.selfId ? [ctx.selfId] : []);
  const unlinkedTerms = new Set((ctx.unlinked ?? []).map((t) => t.toLowerCase()));
  const tokens = html.replace(/\u0000/g, '').replace(/<!--[\s\S]*?-->/g, '').match(/<[^>]*>|[^<]+/g) ?? [];
  let skipping: string | null = null;
  let skipDepth = 0;
  /** A hidden spoiler just ended: the words around it close up ("She is , and" reads "She is, and"). */
  let justHid = false;
  for (let tok of tokens) {
    if (tok.startsWith('<')) {
      const closing = /^<\s*\//.test(tok);
      const tag = (/^<\s*\/?\s*([a-zA-Z0-9]+)/.exec(tok)?.[1] ?? '').toLowerCase();
      if (!tag) continue;
      // Scripts, styles and the like go with what's inside them.
      if (skipping) {
        if (tag === skipping) skipDepth += closing ? -1 : 1;
        if (skipDepth <= 0) skipping = null;
        continue;
      }
      if (!closing && ['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'template', 'noscript', 'textarea', 'select', 'button', 'form'].includes(tag)) {
        if (!/\/>$/.test(tok)) {
          skipping = tag;
          skipDepth = 1;
        }
        continue;
      }
      if (closing) {
        // Close the nearest open tag of this name.
        let i = stack.length - 1;
        while (i >= 0 && stack[i]!.tag !== tag) i -= 1;
        if (i < 0) continue;
        while (stack.length > i) {
          const t = stack.pop()!;
          if (t.hide) {
            hiding -= 1;
            if (!hiding) justHid = true;
          }
          if (t.link) inLink -= 1;
          if (!hiding || t.hide) {
            if (t.close && !(t.hide)) out.push(t.close);
          }
        }
        continue;
      }
      if (!ALLOWED.has(tag)) continue;
      const a = attrsOf(tok);
      const selfClosing = VOID.has(tag) || /\/>$/.test(tok);
      if (hiding) {
        if (!selfClosing) stack.push({ tag, close: '', hide: false });
        continue;
      }
      // A world block: kept as a block readers can open when the site has the thing.
      const block = (['map', 'timeline', 'tree'] as const).find((k) => a[`data-world-${k}`] !== undefined);
      if (block && tag === 'div') {
        const id = a[`data-world-${block}`]!;
        if (ctx.blocks[block].has(id)) out.push(`<div data-site-block="${block}" data-id="${escAttr(id)}"></div>`);
        stack.push({ tag, close: '', hide: true });
        hiding += 1;
        continue;
      }
      // A voice memo is the author's note: never on a site.
      if (tag === 'div' && a['data-world-memo'] !== undefined) {
        stack.push({ tag, close: '', hide: true });
        hiding += 1;
        continue;
      }
      if (tag === 'div' && a['data-world-conversation'] !== undefined) {
        out.push('<div class="conversation">');
        stack.push({ tag, close: '</div>' });
        continue;
      }
      if (tag === 'p' && a['data-speaker'] !== undefined) {
        const sp = a['data-speaker'] ?? '';
        const cardId = sp.startsWith('card:') ? sp.slice(5) : '';
        const name = cardId ? (ctx.cards.has(cardId) ? ctx.nameOf?.(cardId) ?? a['data-name'] : 'Someone') : sp.startsWith('name:') ? sp.slice(5) : '';
        out.push(`<p class="line">${name ? (cardId && ctx.cards.has(cardId) ? `<a class="speaker" href="#/card/${escAttr(cardId)}" data-card="${escAttr(cardId)}">${escText(name)}</a> ` : `<strong class="speaker">${escText(name)}</strong> `) : ''}`);
        if (cardId && ctx.cards.has(cardId)) linked.add(cardId);
        stack.push({ tag, close: '</p>' });
        continue;
      }
      if (tag === 'span' && a['data-spoiler'] === 'hide') {
        stack.push({ tag, close: '', hide: true });
        hiding += 1;
        continue;
      }
      if (tag === 'span' && a['data-spoiler'] === 'blur') {
        out.push('<span class="spoiler" tabindex="0" role="button" aria-label="A spoiler: show it">');
        stack.push({ tag, close: '</span>' });
        continue;
      }
      if (tag === 'span' && a['data-card']) {
        const id = a['data-card']!;
        if (ctx.cards.has(id) && id !== ctx.selfId && !inLink) {
          linked.add(id);
          out.push(`<a href="#/card/${escAttr(id)}" data-card="${escAttr(id)}">`);
          stack.push({ tag, close: '</a>', link: true });
          inLink += 1;
        } else stack.push({ tag, close: '' });
        continue;
      }
      if (tag === 'a') {
        const href = a.href ?? '';
        if (/^(https?:|mailto:)/i.test(href) && !inLink) {
          out.push(`<a href="${escAttr(href)}" target="_blank" rel="noopener noreferrer nofollow">`);
          stack.push({ tag, close: '</a>', link: true });
          inLink += 1;
        } else stack.push({ tag, close: '' });
        continue;
      }
      if (tag === 'img') {
        const src = a.src ?? '';
        if (/^data:image\/(png|jpeg|webp|gif);base64,/i.test(src)) out.push(`<img src="${escAttr(ctx.onPicture ? `file:${ctx.onPicture(src)}` : src)}" alt="${escAttr(a.alt ?? '')}">`);
        else if (/^https:\/\//i.test(src)) out.push(`<img src="${escAttr(src)}" alt="${escAttr(a.alt ?? '')}" loading="lazy" referrerpolicy="no-referrer">`);
        continue;
      }
      if (VOID.has(tag)) {
        out.push(`<${tag}>`);
        continue;
      }
      // Plain tags keep only what reads: alignment, a passage set apart, a table cell's span.
      const keep: string[] = [];
      const align = /text-align:\s*(left|right|center|justify)/i.exec(a.style ?? '')?.[1];
      if (align) keep.push(`style="text-align:${align.toLowerCase()}"`);
      if (a['data-book'] && /^[a-z]{2,12}$/.test(a['data-book'])) keep.push(`class="book-${a['data-book']}"`);
      if ((tag === 'td' || tag === 'th') && /^\d{1,2}$/.test(a.colspan ?? '')) keep.push(`colspan="${a.colspan}"`);
      if (tag === 'li' && a['data-checked'] !== undefined) keep.push(`data-checked="${a['data-checked'] === 'true' ? 'true' : 'false'}"`);
      const name = tag === 'b' ? 'strong' : tag === 'i' ? 'em' : tag === 'h1' ? 'h2' : tag;
      out.push(`<${name}${keep.length ? ` ${keep.join(' ')}` : ''}>`);
      if (!selfClosing) stack.push({ tag, close: `</${name}>` });
      continue;
    }
    if (hiding || skipping) continue;
    if (justHid) {
      justHid = false;
      const last = out.length - 1;
      if (last >= 0 && / $/.test(out[last]!)) {
        if (/^\s*[,.;:!?)\]…]/.test(tok)) {
          out[last] = out[last]!.replace(/ +$/, '');
          tok = tok.replace(/^\s+/, '');
        } else if (/^\s/.test(tok)) out[last] = out[last]!.replace(/ +$/, '');
      }
    }
    // Text: each card's first mention here becomes a link.
    if (inLink || !ctx.index.pattern) {
      out.push(tok);
      continue;
    }
    const matches = findNames(tok, ctx.index).filter((m) => ctx.cards.has(m.cardId) && !linked.has(m.cardId) && !unlinkedTerms.has(m.text.toLowerCase()));
    let at = 0;
    let piece = '';
    for (const m of matches) {
      if (linked.has(m.cardId)) continue;
      // Not inside an entity (&amp;).
      if (/&[#\w]*$/.test(tok.slice(0, m.from))) continue;
      linked.add(m.cardId);
      piece += `${tok.slice(at, m.from)}<a href="#/card/${escAttr(m.cardId)}" data-card="${escAttr(m.cardId)}">${tok.slice(m.from, m.to)}</a>`;
      at = m.to;
    }
    out.push(piece + tok.slice(at));
  }
  while (stack.length) {
    const t = stack.pop()!;
    if (t.close && !t.hide && !hiding) out.push(t.close);
    if (t.hide) hiding -= 1;
  }
  return out.join('');
}

/** How many spoilers a text has, blurred and hidden (said before publishing). */
export function spoilersIn(html: string): { blur: number; hide: number } {
  return { blur: (html.match(/data-spoiler="blur"/g) ?? []).length, hide: (html.match(/data-spoiler="hide"/g) ?? []).length };
}

// ---- Making the snapshot ---------------------------------------------------------------------------------------------

export function valueText(v: unknown): string {
  if (Array.isArray(v)) return v.map(String).join(', ');
  if (typeof v === 'number') return String(v);
  return typeof v === 'string' ? v : '';
}

export interface SnapshotResult {
  snapshot: SiteSnapshot;
  files: SnapshotFile[];
  /** Said to the author before it goes out. */
  report: { cards: number; leftOut: number; secret: number; maps: number; timelines: number; trees: number; chapters: number; words: number; spoilersBlurred: number; spoilersHidden: number; chars: number };
}

/** The snapshot of a world for a site, as it is now. `at` is when it's published. */
/**
 * Seals what's inside locked placed assets with their words: done after the snapshot is made (sealing is
 * asynchronous), before it's published or previewed. The word itself never stays in the snapshot.
 */
export async function sealLocked(result: SnapshotResult, picture?: (fileId: string) => Promise<string | null>): Promise<SnapshotResult> {
  for (const m of result.snapshot.maps) {
    for (const s of m.spots ?? []) {
      if (!s.toSeal) continue;
      // A locked thing's picture goes inside what's sealed, read and made small here; never a public file.
      const inside: SnapInside[] = [];
      for (const t of s.toSeal.inside) {
        const { pictureFile, ...rest } = t;
        const data = pictureFile && picture ? await picture(pictureFile).catch(() => null) : null;
        inside.push({ ...rest, ...(data ? { pictureData: data } : {}) });
      }
      s.locked = { sealed: await seal(inside, s.toSeal.word), ...(s.locked?.hint ? { hint: s.locked.hint } : {}) };
      delete s.toSeal;
    }
  }
  return result;
}

export function buildSnapshot(site: WorldSite, content: WorldContent, at: string): SnapshotResult {
  const { world } = content;
  const cal: WorldCalendar = world.calendar ? cleanCalendar(world.calendar) : DEFAULT_CALENDAR;
  const files: SnapshotFile[] = [];
  const fileRefs = new Map<string, string>();
  const fileFor = (from: SnapshotFile['from'], kind: SnapshotFile['kind']): string => {
    const key = 'fileId' in from ? `f:${from.fileId}` : `d:${from.dataUrl.length}:${from.dataUrl.slice(-64)}`;
    const known = fileRefs.get(key);
    if (known) return known;
    const ref = `${kind}-${files.length + 1}`;
    fileRefs.set(key, ref);
    files.push({ ref, from, kind });
    return ref;
  };

  const live = content.cards.filter((c) => !c.archived);
  const cards = siteCards(site, world, live);
  const inSite = new Set(cards.map((c) => c.id));
  const index = buildNameIndex(cards);
  const nameOf = (id: string) => (inSite.has(id) ? content.cards.find((c) => c.id === id)?.name : undefined);
  const maps = content.maps.filter((m) => site.maps.includes(m.id));
  const timelines = content.timelines.filter((t) => site.timelines.includes(t.id));
  const trees = content.trees.filter((t) => site.trees.includes(t.id));
  const blocks = { map: new Set(maps.map((m) => m.id)), timeline: new Set(timelines.map((t) => t.id)), tree: new Set(trees.map((t) => t.id)) };
  const ctx = (selfId: string, unlinked?: string[]): ReaderContext => ({ cards: inSite, index, selfId, unlinked, blocks, onPicture: (dataUrl) => fileFor({ dataUrl }, 'picture'), nameOf });
  let spoilersBlurred = 0;
  let spoilersHidden = 0;
  const countSpoilers = (html: string) => {
    const s = spoilersIn(html);
    spoilersBlurred += s.blur;
    spoilersHidden += s.hide;
  };

  // Types: those with cards in the site, and their parents.
  const usedTypes = new Set(cards.map((c) => c.typeId));
  for (const t of world.types) if (usedTypes.has(t.id) && t.parentId) usedTypes.add(t.parentId);
  const types: SnapType[] = world.types.filter((t) => usedTypes.has(t.id)).map((t: CardType) => ({ id: t.id, name: t.name, plural: t.plural, icon: TYPE_ICONS.includes(t.icon) ? t.icon : 'sparkles', color: TYPE_COLORS.includes(t.color) ? t.color : 'grey', ...(t.parentId ? { parentId: t.parentId } : {}) }));

  const snapCards: SnapCard[] = cards.map((c) => {
    countSpoilers(c.html);
    const facts: SnapFact[] = [];
    for (const p of propertiesOf(world.types, c.typeId)) {
      const v = c.values[p.id];
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue;
      if (p.kind === 'reference') {
        const refs = (Array.isArray(v) ? v : [String(v)]).filter((id) => inSite.has(id));
        if (!refs.length) continue;
        facts.push({ label: p.name, text: refs.map((id) => nameOf(id)!).join(', '), links: refs.map((id) => ({ id, name: nameOf(id)! })) });
      } else facts.push({ label: p.name, text: valueText(v) });
    }
    const html = readerHtml(c.html, ctx(c.id, c.unlinked));
    const summary = htmlToText(html).replace(/\s+/g, ' ').trim().slice(0, 220);
    return {
      id: c.id,
      name: c.name,
      aliases: c.aliases,
      typeId: c.typeId,
      ...(c.picture ? { picture: fileFor({ dataUrl: c.picture }, 'picture') } : {}),
      facts,
      html,
      summary,
      ...(c.parentId && inSite.has(c.parentId) ? { parentId: c.parentId } : {}),
      childIds: cards.filter((x) => x.parentId === c.id).map((x) => x.id),
    };
  });

  const snapMaps: SnapMap[] = maps.map((m) => {
    const shown = new Set(m.layers.filter((l) => !l.hidden).map((l) => l.id));
    const pts = pointMap(m);
    const onLayer = (layerId: string) => shown.has(layerId) || !m.layers.some((l) => l.id === layerId);
    return {
      id: m.id,
      name: m.name,
      picture: fileFor({ fileId: m.picture.fileId }, 'map'),
      width: m.picture.width,
      height: m.picture.height,
      ...(m.floor?.building ? { floor: { building: m.floor.building, storey: m.floor.storey } } : {}),
      pins: m.pins
        .filter((p) => onLayer(p.layerId) && (!p.cardId || inSite.has(p.cardId)) && (p.cardId || p.name || (p.mapId && blocks.map.has(p.mapId))))
        .map((p) => ({ x: Math.round(p.x), y: Math.round(p.y), ...(p.cardId ? { cardId: p.cardId } : {}), ...(p.name ? { name: p.name } : {}), ...(p.mapId && blocks.map.has(p.mapId) ? { mapId: p.mapId } : {}), ...(p.color ? { color: p.color } : {}), ...(p.icon ? { icon: p.icon } : {}), ...(() => {
          const look = pinAssetOf(p);
          if (!look) return {};
          // An author's own asset: its picture, published with the site.
          const own = world.assets?.find((a) => a.id === look.id);
          if (own) return { ownAsset: fileFor({ fileId: own.fileId }, 'picture') };
          return { asset: look.id, ...(look.fill ? { assetFill: look.fill } : {}) };
        })(), ...(p.url ? { url: p.url } : {}) })),
      regions: regionsAsDrawn(m)
        .filter((g) => onLayer(g.layerId))
        .map((g) => {
          const ring = ringOf(m, g, pts).map((p) => [Math.round(p.x), Math.round(p.y)] as [number, number]);
          const mid = ring.reduce((s, p) => [s[0] + p[0] / ring.length, s[1] + p[1] / ring.length], [0, 0]);
          return {
            ring,
            fill: g.fill,
            pattern: g.pattern,
            opacity: g.opacity,
            ...(g.label ? { label: { text: g.label.text, x: Math.round(mid[0] + g.label.dx), y: Math.round(mid[1] + g.label.dy), size: g.label.style.size, color: g.label.style.color, outline: g.label.style.outline, font: g.label.style.font } } : {}),
            ...(g.cardId && inSite.has(g.cardId) ? { cardId: g.cardId } : {}),
            ...(g.mapId && blocks.map.has(g.mapId) ? { mapId: g.mapId } : {}),
            ...(g.url ? { url: g.url } : {}),
          };
        })
        .filter((g) => g.ring.length >= 3),
      labels: m.labels.filter((l) => onLayer(l.layerId) && !labelPathD(l)).map((l) => ({ x: Math.round(l.x), y: Math.round(l.y), text: l.text, size: l.style.size, color: l.style.color, outline: l.style.outline, font: l.style.font, rotation: l.style.rotation, ...(l.url ? { url: l.url } : {}) })),
      ...(() => {
        // The map maker's work: only what's on visible layers, and the legend names only cards in the site.
        const style = m.carto?.style ?? 'plain';
        const back = (style !== 'plain' ? styleMarkup(m, style) : '') + (m.carto?.grid ? gridMarkup(m, m.carto.grid) : '') + laneMarkup(m, new Set(m.layers.filter((l) => onLayer(l.id)).map((l) => l.id)), world.routeKinds ?? []);
        // Own assets point at their published files (`site-file:<ref>`, which the reader resolves); names under them, a card's only when it's in the site.
        const ownFile = (id: string) => { const a = world.assets?.find((x) => x.id === id); return a ? `site-file:${fileFor({ fileId: a.fileId }, 'picture')}` : undefined; };
        const decoName = (d: (typeof m.decorations & object)[number]): string => d.name || (d.cardId && inSite.has(d.cardId) ? nameOf(d.cardId) ?? '' : '');
        const shownDecos = (m.decorations ?? []).filter((d) => onLayer(d.layerId));
        const under = bordersMarkup(m, Math.max(1, Math.max(m.picture.width, m.picture.height) / 1200), new Set(m.layers.filter((l) => onLayer(l.id)).map((l) => l.id))) + shownDecos.map((d) => decorationMarkup(d, ownFile)).join('') + shownDecos.map((d) => decorationNameMarkup(d, decoName(d), m.carto?.style === 'night')).join('') + m.labels.filter((l) => onLayer(l.layerId) && labelPathD(l)).map((l) => curvedLabelMarkup(l, m.id)).join('');
        const visibleMap = { ...m, decorations: (m.decorations ?? []).filter((d) => onLayer(d.layerId)), regions: m.regions.filter((g) => onLayer(g.layerId)) };
        // Journeys: those shown on the map whose card is in the site (or that have none).
        const journeysHere = site.noJourneys ? [] : journeysDrawnOn((content.journeys ?? []).filter((j) => !j.cardId || inSite.has(j.cardId)), m.id, { mapsById: new Map(content.maps.map((x) => [x.id, x])), maps: content.maps, routeKinds: world.routeKinds ?? [] });
        const trails = journeysHere.length ? wrapCopies(m, journeysMarkup(journeysHere, Math.max(1, Math.max(m.picture.width, m.picture.height) / 1200))) : '';
        const over = trails + (m.carto ? furnitureMarkup(visibleMap, legendItems(visibleMap, (id) => { const g = m.regions.find((x) => x.id === id); return g?.cardId && inSite.has(g.cardId) ? nameOf(g.cardId) : undefined; }, world.routeKinds ?? [])) : '');
        // What's inside, as readers may have it (hidden things left out; a card only when it's in the site).
        // A locked one's pictures go inside what's sealed, so they're not among the site's files.
        const insideOf = (d: (typeof shownDecos)[number]): SnapInside[] =>
          forReaders(d.inside ?? []).map((t) => ({ kind: t.kind, title: t.title, ...(t.text ? { text: t.text } : {}), ...(t.cardId && inSite.has(t.cardId) ? { cardId: t.cardId } : {}), ...(t.picture ? (d.lock ? { pictureFile: t.picture } : { picture: fileFor({ fileId: t.picture }, 'picture') }) : {}), ...(t.show === 'blurred' ? { blurred: true as const } : {}) }));
        const spots: SnapSpot[] = shownDecos
          .map((d) => ({ d, inside: insideOf(d) }))
          .filter(({ d, inside }) => (d.cardId && inSite.has(d.cardId)) || (d.mapId && blocks.map.has(d.mapId)) || inside.length || d.url)
          .map(({ d, inside }) => ({
            x: Math.round(d.x),
            y: Math.round(d.y),
            r: Math.round(d.size / 2),
            ...(d.cardId && inSite.has(d.cardId) ? { cardId: d.cardId } : {}),
            ...(d.mapId && blocks.map.has(d.mapId) ? { mapId: d.mapId } : {}),
            ...(decoName(d) ? { name: decoName(d) } : {}),
            ...(d.url ? { url: d.url } : {}),
            ...(inside.length ? (d.lock ? { toSeal: { word: d.lock.word, inside }, locked: { sealed: { salt: '', iv: '', data: '' }, ...(d.lock.hint ? { hint: d.lock.hint } : {}) } } : { inside }) : {}),
          }));
        // On a planet, what's drawn by hand runs on past the edges: the markup is repeated east and west here, the rest by the reader.
        const backW = wrapCopies(m, back);
        const underW = wrapCopies(m, under);
        return { ...(STYLE_FILTER[style] ? { filter: STYLE_FILTER[style] } : {}), ...(backW ? { back: backW } : {}), ...(underW ? { under: underW } : {}), ...(over ? { over } : {}), ...(spots.length ? { spots } : {}), ...(m.painted?.wrap ? { wrap: true as const } : {}) };
      })(),
    };
  });

  const snapTimelines: SnapTimeline[] = timelines.map((t) => ({
    id: t.id,
    name: t.name,
    lanes: t.lanes.map((l) => ({ id: l.id, name: l.name })),
    events: [...t.events]
      .sort((a, b) => toHours(cal, a.at) - toHours(cal, b.at))
      .map((e) => ({ id: e.id, laneId: e.laneId, when: dateName(cal, e.at), order: toHours(cal, e.at), name: eventName({ name: e.name, starId: e.starId && inSite.has(e.starId) ? e.starId : undefined, cardIds: e.cardIds.filter((id) => inSite.has(id)) }, nameOf), cardIds: e.cardIds.filter((id) => inSite.has(id)), ...(e.description ? { description: e.description } : {}), ...(e.color ? { color: e.color } : {}) })),
    ages: t.ages.map((g) => ({ id: g.id, name: g.name, from: dateName(cal, g.start), to: dateName(cal, g.end), start: toHours(cal, g.start), end: toHours(cal, g.end), color: g.color, cardIds: g.cardIds.filter((id) => inSite.has(id)), ...(g.description ? { description: g.description } : {}) })),
  }));

  const snapTrees: SnapTree[] = trees.map((t) => ({
    id: t.id,
    name: t.name,
    versions: t.versions.map((v) => {
      // Someone whose card isn't published is left out, with their ties.
      const gone = new Set(v.nodes.filter((n) => n.cardId && !inSite.has(n.cardId)).map((n) => n.id));
      const ties = v.ties.filter((x) => !gone.has(x.from) && !gone.has(x.to));
      const tieIds = new Set(ties.map((x) => x.id));
      const nodeIds = new Set(v.nodes.filter((n) => !gone.has(n.id)).map((n) => n.id));
      return {
        name: v.name,
        nodes: v.nodes.filter((n) => !gone.has(n.id)).map((n) => ({ id: n.id, x: n.x, y: n.y, ...(n.cardId ? { cardId: n.cardId } : {}), name: (n.cardId ? nameOf(n.cardId) : n.name) ?? 'Someone', ...(n.deceased ? { deceased: true } : {}) })),
        ties: ties
          .filter((x) => nodeIds.has(x.to) && (nodeIds.has(x.from) || tieIds.has(x.from)))
          .map((x) => {
            const k = kindOf(t, x.kindId);
            return { from: x.from, to: x.to, says: x.label || k?.name || '', shape: k?.shape ?? 'side', style: x.style ?? k?.style ?? 'solid' };
          }),
      };
    }),
  }));
  // A tie hanging from a partnership names the partnership's tie: keep those ids readable (tie ids aren't kept, so
  // a child's tie is rewritten to hang from the pair's two people).
  for (const [ti, t] of trees.entries()) {
    t.versions.forEach((v, vi) => {
      const out = snapTrees[ti]!.versions[vi]!;
      const pairs = new Map(v.ties.map((x) => [x.id, x]));
      out.ties = out.ties.map((x) => {
        const pair = pairs.get(x.from);
        return pair ? { ...x, from: `${pair.from}+${pair.to}` } : x;
      });
    });
  }

  let chaptersOut = 0;
  let words = 0;
  const snapStories: SnapStory[] = [];
  for (const choice of site.stories) {
    const story = content.stories.find((s) => s.id === choice.storyId);
    if (!story) continue;
    const all = chaptersOf(story, content.chapters);
    const heads = chapterHeads(all);
    const chosen = siteChapters(choice, story, content.chapters);
    snapStories.push({
      id: story.id,
      name: story.name,
      ...(story.blurb ? { blurb: story.blurb } : {}),
      ...(story.cover ? { cover: fileFor({ dataUrl: story.cover }, 'picture') } : {}),
      ...(story.font ? { font: story.font } : {}),
      chapters: chosen.map((c) => {
        const draft = c.drafts.find((d) => d.id === c.readerDraftId) ?? c.drafts.find((d) => d.id === c.draftId) ?? c.drafts[0];
        const raw = draft?.html ?? '';
        countSpoilers(raw);
        const html = readerHtml(raw, ctx(c.id, c.unlinked));
        const w = countWords(htmlToText(html));
        chaptersOut += 1;
        words += w;
        return { id: c.id, head: heads.get(c.id) ?? '', title: c.title, html, words: w, ...(c.sound ? { sound: { file: fileFor({ fileId: c.sound.fileId }, 'sound'), loop: c.sound.loop, volume: c.sound.volume } } : {}) };
      }),
    });
  }

  const snapshot: SiteSnapshot = {
    v: 1,
    site: {
      name: site.name,
      address: site.address,
      layout: site.layout,
      hue: site.hue,
      font: site.font,
      scheme: site.scheme,
      tagline: site.tagline,
      intro: site.intro,
      featured: site.featured.filter((id) => inSite.has(id)),
      ...(site.atlasMapId && blocks.map.has(site.atlasMapId) ? { atlasMapId: site.atlasMapId } : {}),
      reading: site.reading,
    },
    world: { name: world.name, description: world.description },
    types,
    cards: snapCards,
    maps: snapMaps,
    timelines: snapTimelines,
    trees: snapTrees,
    stories: snapStories,
    files: {},
    publishedAt: at,
  };
  const secret = live.filter((c) => c.secret).length;
  return {
    snapshot,
    files,
    report: { cards: snapCards.length, leftOut: live.length - snapCards.length - secret, secret, maps: snapMaps.length, timelines: snapTimelines.length, trees: snapTrees.length, chapters: chaptersOut, words, spoilersBlurred, spoilersHidden, chars: JSON.stringify(snapshot).length },
  };
}

// ---- Reading a snapshot (the reader's side) ---------------------------------------------------------------------------

/** A snapshot that came from the database, checked for its shape before anything is drawn. */
export function isSnapshot(raw: unknown): raw is SiteSnapshot {
  const r = raw as SiteSnapshot | null;
  return !!r && r.v === 1 && !!r.site && typeof r.site.name === 'string' && Array.isArray(r.cards) && Array.isArray(r.maps) && Array.isArray(r.timelines) && Array.isArray(r.trees) && Array.isArray(r.stories) && !!r.files && typeof r.files === 'object';
}

export interface SearchHit {
  kind: 'card' | 'map' | 'timeline' | 'tree' | 'story' | 'chapter';
  id: string;
  storyId?: string;
  title: string;
  sub: string;
  score: number;
}

const fold = (s: string) => plain(s).toLowerCase();

/** How many single-letter changes make one word the other (at most `most`; more answers most + 1). */
export function editDistance(a: string, b: string, most = 2): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j += 1) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      best = Math.min(best, cur[j]!);
    }
    if (best > most) return most + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

function nameScore(q: string, name: string): number {
  const n = fold(name);
  if (n === q) return 100;
  if (n.startsWith(q)) return 80;
  if (n.split(/[^a-z0-9]+/).some((w) => w.startsWith(q))) return 70;
  if (n.includes(q)) return 55;
  // A slip of the keys: each word of the query near a word of the name.
  const qs = q.split(/\s+/).filter(Boolean);
  const ws = n.split(/[^a-z0-9]+/).filter(Boolean);
  if (qs.length && qs.every((qw) => qw.length >= 4 && ws.some((w) => editDistance(qw, w.slice(0, Math.max(qw.length, w.length)), qw.length >= 8 ? 2 : 1) <= (qw.length >= 8 ? 2 : 1)))) return 40;
  return 0;
}

/** Search across a site: names and other names first (accents and small slips forgiven), then words in the text. */
export function searchSite(s: SiteSnapshot, query: string, most = 20): SearchHit[] {
  const q = fold(query.trim()).replace(/\s+/g, ' ');
  if (!q) return [];
  const hits: SearchHit[] = [];
  const typeName = new Map(s.types.map((t) => [t.id, t.name]));
  for (const c of s.cards) {
    const score = Math.max(nameScore(q, c.name), ...c.aliases.map((a) => nameScore(q, a) - 5));
    if (score > 0) hits.push({ kind: 'card', id: c.id, title: c.name, sub: typeName.get(c.typeId) ?? '', score });
    else {
      const text = fold(htmlToText(c.html));
      const at = text.indexOf(q);
      if (at >= 0) hits.push({ kind: 'card', id: c.id, title: c.name, sub: `…${htmlToText(c.html).slice(Math.max(0, at - 40), at + 80).replace(/\s+/g, ' ')}…`, score: 20 });
    }
  }
  for (const m of s.maps) if (nameScore(q, m.name)) hits.push({ kind: 'map', id: m.id, title: m.name, sub: 'A map', score: nameScore(q, m.name) - 2 });
  for (const t of s.timelines) if (nameScore(q, t.name)) hits.push({ kind: 'timeline', id: t.id, title: t.name, sub: 'A timeline', score: nameScore(q, t.name) - 2 });
  for (const t of s.trees) if (nameScore(q, t.name)) hits.push({ kind: 'tree', id: t.id, title: t.name, sub: 'A family or group', score: nameScore(q, t.name) - 2 });
  for (const st of s.stories) {
    if (nameScore(q, st.name)) hits.push({ kind: 'story', id: st.id, title: st.name, sub: 'A story', score: nameScore(q, st.name) - 2 });
    for (const ch of st.chapters) {
      const title = nameScore(q, ch.title);
      if (title) {
        hits.push({ kind: 'chapter', id: ch.id, storyId: st.id, title: ch.title, sub: `${ch.head} of ${st.name}`, score: title - 4 });
        continue;
      }
      const text = htmlToText(ch.html);
      const at = fold(text).indexOf(q);
      if (at >= 0) hits.push({ kind: 'chapter', id: ch.id, storyId: st.id, title: ch.title, sub: `…${text.slice(Math.max(0, at - 40), at + 80).replace(/\s+/g, ' ')}…`, score: 15 });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, most);
}

/** Minutes a chapter takes to read (about 230 words a minute). */
export const readingMinutes = (words: number) => Math.max(1, Math.round(words / 230));
