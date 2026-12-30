/**
 * Worlds (Pages → Worlds): what a world, its card types and its cards are, and how
 * anything that claims to be one is cleaned before it's kept. Pure: no browser, no store, so the rules tests and the
 * AI connections' tools use it as it is.
 *
 * A world is shared the way a CRM space is: an owner, and members who may view (and comment, later), edit, or edit and
 * share. Its types live inside the world (they're small); each card is its own item.
 */

import { cleanRouteKinds, type RouteKind } from './routes';
import { cleanOwnAssets, type OwnAsset } from './mapAssets';
import { cleanCalendar, type DateParts, type WorldCalendar } from './calendar';

export type WorldRole = 'viewer' | 'editor' | 'admin';

export interface WorldMember {
  personId: string;
  role: WorldRole;
}

export type PropertyKind = 'text' | 'number' | 'date' | 'choice' | 'reference';

export interface PropertyDef {
  id: string;
  name: string;
  kind: PropertyKind;
  /** A choice's options, in order. */
  options?: string[];
  /** A choice of several, or a reference to several cards. */
  many?: boolean;
  /** A reference's card type (its subtypes' cards count too). */
  refType?: string;
}

/** The icons a type can have (drawn by WorldIcon). */
export const TYPE_ICONS = ['user', 'users', 'map-pin', 'castle', 'shield', 'gem', 'calendar', 'sparkles', 'book', 'flag', 'swords', 'leaf', 'paw', 'scroll', 'building', 'rocket', 'cpu', 'heart', 'crown', 'globe'] as const;
export type TypeIcon = (typeof TYPE_ICONS)[number];

/** A type's colour: one of LiferOS's accents, checked for light and dark. Always shown with the type's name. */
export const TYPE_COLORS = ['indigo', 'cyan', 'amber', 'emerald', 'rose', 'purple', 'blue', 'grey'] as const;
export type TypeColor = (typeof TYPE_COLORS)[number];

export const TYPE_COLOR_VAR: Record<TypeColor, string> = {
  indigo: 'var(--accent-primary-text)',
  cyan: 'var(--cyan)',
  amber: 'var(--accent-amber)',
  emerald: 'var(--accent-emerald)',
  rose: 'var(--accent-rose)',
  purple: 'var(--accent-purple)',
  blue: 'var(--accent-blue)',
  grey: 'var(--text-muted)',
};

export interface CardType {
  id: string;
  name: string;
  plural: string;
  icon: TypeIcon;
  color: TypeColor;
  /** A subtype's parent type (Kingdom under Places). */
  parentId?: string;
  properties: PropertyDef[];
  /** The text a new card of this type starts with (HTML). */
  template?: string;
}

export interface World {
  id: string;
  name: string;
  description: string;
  genre: string;
  /** The world's accent, a hue 0–359 (its cover and switcher tile). */
  hue: number;
  ownerId: string;
  members: WorldMember[];
  types: CardType[];
  /** How fast people get about, for travel times on its maps (DEFAULT_SPEEDS until changed). */
  travel?: TravelSpeed[];
  /** Kinds of route of the world's own: a name, colour, line style, width and speed. */
  routeKinds?: RouteKind[];
  /** Map assets the authors brought in: pictures kept as the world's files, used like LiferOS's own. */
  assets?: OwnAsset[];
  /** The world's own calendar, for its timelines (calendar.ts); the simple one until the author sets it. */
  calendar?: WorldCalendar;
  /** How the world looks in LiferOS: a background picture, fonts, a grain. Its colour is `hue`. */
  theme?: WorldTheme;
  /** Other ages of the world: the world as it was or will be, each card with its own version there. */
  eras?: WorldEra[];
  createdAt: string;
  updatedAt: string;
}

/** A world's look: its accent is the world's hue; the rest is here. Fonts are Fontshare slugs ('' = the system's). */
export interface WorldTheme {
  /** A picture behind the world's frame, a file of the world. */
  background?: string;
  /** How much the picture is dimmed under the text, 0.3 to 0.95. */
  dim?: number;
  headingFont?: string;
  bodyFont?: string;
  /** A fine grain over the glass. */
  grain?: boolean;
}

/** Another age of the world: its cards can have versions of their own there (Card.eras). */
export interface WorldEra {
  id: string;
  name: string;
  /** When it begins, in the world's calendar (for ordering; optional). */
  start?: DateParts;
  note?: string;
  /** Its own colour and look, else the world's. */
  hue?: number;
  theme?: WorldTheme;
}

/** A card as it is in an era: only what differs from the card as it always is. */
export interface CardEraVersion {
  name?: string;
  html?: string;
  picture?: string;
  values?: Record<string, PropertyValue>;
  /** It isn't there in this era (not yet born, long gone). */
  gone?: boolean;
}

/** A way of travelling and how far it goes in a day's travel. */
export interface TravelSpeed {
  id: string;
  name: string;
  kmPerDay: number;
  /** The unit it's written in (a ship's speed in AU or light-years a day, Stage 13); kept in km a day all the same. */
  unit?: 'km' | 'au' | 'ly';
}
/** Speeds for space, added to a world with its first space map. */
export const SPACE_SPEEDS: TravelSpeed[] = [
  { id: 'sublight', name: 'At sublight', kmPerDay: 2 * 149_597_870.7, unit: 'au' },
  { id: 'jump', name: 'By jump drive', kmPerDay: 9_460_730_472_580.8, unit: 'ly' },
];
export const DEFAULT_SPEEDS: TravelSpeed[] = [
  { id: 'foot', name: 'On foot', kmPerDay: 30 },
  { id: 'horse', name: 'On horseback', kmPerDay: 60 },
  { id: 'cart', name: 'By cart', kmPerDay: 25 },
  { id: 'ship', name: 'By ship', kmPerDay: 150 },
];

export function cleanSpeeds(raw: unknown): TravelSpeed[] {
  if (!Array.isArray(raw)) return DEFAULT_SPEEDS;
  const out: TravelSpeed[] = [];
  for (const s of raw) {
    const ss = s as Record<string, unknown>;
    const name = str(ss?.name, 40);
    if (!isId(ss?.id) || !name || out.some((x) => x.id === ss.id) || typeof ss.kmPerDay !== 'number' || !(ss.kmPerDay > 0)) continue;
    out.push({ id: ss.id, name, kmPerDay: Math.round(Math.min(1e17, ss.kmPerDay) * 100) / 100, ...(ss.unit === 'au' || ss.unit === 'ly' ? { unit: ss.unit } : {}) });
  }
  return out.slice(0, 12);
}

export type PropertyValue = string | number | string[];

export interface Card {
  id: string;
  worldId: string;
  kind: 'card';
  name: string;
  aliases: string[];
  typeId: string;
  /** The middle 3 by 4 of a picture, as a small data URL (cardPicture in images.ts). */
  picture?: string;
  values: Record<string, PropertyValue>;
  /** The card's text (Tiptap HTML). Links to other cards are `<span data-card="id">`. */
  html: string;
  /** The card it's part of (a district in its city). */
  parentId?: string;
  /** Names kept plain in this card's text ("Don't link here"). */
  unlinked?: string[];
  archived?: boolean;
  /** Kept out of every published site, whatever a site picks. */
  secret?: boolean;
  /** Its versions in the world's other eras, by era id. */
  eras?: Record<string, CardEraVersion>;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  /** An agent made the last change (its name). */
  by?: string;
}

/** What's kept as items of a world: cards, and maps (maps.ts). Timelines, trees, stories and chapters join in their stages. */
export type ItemKind = 'card' | 'map' | 'timeline' | 'tree' | 'story' | 'chapter' | 'canvas' | 'site' | 'language' | 'journey';

// ---- Limits ---------------------------------------------------------------------------------------------------------

export const LIMITS = {
  name: 120,
  alias: 80,
  aliases: 12,
  description: 600,
  types: 60,
  properties: 30,
  options: 40,
  option: 60,
  /** A card's text, as HTML. */
  html: 300_000,
  /** A card's picture, as a data URL. */
  picture: 120_000,
  value: 2000,
  members: 8,
  unlinked: 60,
  eras: 12,
} as const;

// ---- Cleaning -------------------------------------------------------------------------------------------------------

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
const uniq = (list: string[]) => [...new Set(list)];

export const ROLES: WorldRole[] = ['viewer', 'editor', 'admin'];
export const PROPERTY_KINDS: PropertyKind[] = ['text', 'number', 'date', 'choice', 'reference'];

export function cleanProperty(raw: unknown): PropertyDef | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, 60);
  if (!isId(r.id) || !name) return null;
  const kind = oneOf(r.kind, PROPERTY_KINDS, 'text');
  const p: PropertyDef = { id: r.id, name, kind };
  if (kind === 'choice') {
    p.options = uniq((Array.isArray(r.options) ? r.options : []).map((o) => str(o, LIMITS.option)).filter(Boolean)).slice(0, LIMITS.options);
  }
  if ((kind === 'choice' || kind === 'reference') && r.many === true) p.many = true;
  if (kind === 'reference' && isId(r.refType)) p.refType = r.refType;
  return p;
}

export function cleanType(raw: unknown): CardType | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, 40);
  if (!isId(r.id) || !name) return null;
  const properties: PropertyDef[] = [];
  const seen = new Set<string>();
  for (const p of Array.isArray(r.properties) ? r.properties : []) {
    const clean = cleanProperty(p);
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id);
      properties.push(clean);
    }
  }
  return {
    id: r.id,
    name,
    plural: str(r.plural, 40) || `${name}s`,
    icon: oneOf(r.icon, TYPE_ICONS, 'sparkles'),
    color: oneOf(r.color, TYPE_COLORS, 'grey'),
    ...(isId(r.parentId) && r.parentId !== r.id ? { parentId: r.parentId } : {}),
    properties: properties.slice(0, LIMITS.properties),
    ...(typeof r.template === 'string' && r.template.trim() ? { template: r.template.replace(/\u0000/g, '').slice(0, 20_000) } : {}),
  };
}

export function cleanWorld(raw: unknown): World | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, LIMITS.name);
  if (!isId(r.id) || !name || typeof r.ownerId !== 'string' || !r.ownerId) return null;
  const now = new Date().toISOString();
  const types: CardType[] = [];
  const typeIds = new Set<string>();
  for (const t of Array.isArray(r.types) ? r.types : []) {
    const clean = cleanType(t);
    if (clean && !typeIds.has(clean.id)) {
      typeIds.add(clean.id);
      types.push(clean);
    }
  }
  // A parent that isn't there (or would make a loop) is dropped.
  for (const t of types) {
    if (!t.parentId) continue;
    let p: string | undefined = t.parentId;
    const path = new Set([t.id]);
    while (p && typeIds.has(p) && !path.has(p)) {
      path.add(p);
      p = types.find((x) => x.id === p)?.parentId;
    }
    if (!typeIds.has(t.parentId) || (p !== undefined && path.has(p))) delete t.parentId;
  }
  const members: WorldMember[] = [];
  for (const m of Array.isArray(r.members) ? r.members : []) {
    const mm = m as Record<string, unknown>;
    if (typeof mm?.personId !== 'string' || !mm.personId || mm.personId === r.ownerId || members.some((x) => x.personId === mm.personId)) continue;
    members.push({ personId: mm.personId, role: oneOf(mm.role, ROLES, 'viewer') });
  }
  return {
    id: r.id,
    name,
    description: str(r.description, LIMITS.description),
    genre: str(r.genre, 40),
    hue: typeof r.hue === 'number' && Number.isFinite(r.hue) ? Math.round(((r.hue % 360) + 360) % 360) : 200,
    ownerId: r.ownerId,
    members: members.slice(0, LIMITS.members),
    types: types.slice(0, LIMITS.types),
    ...(Array.isArray(r.travel) ? { travel: cleanSpeeds(r.travel) } : {}),
    ...(cleanRouteKinds(r.routeKinds).length ? { routeKinds: cleanRouteKinds(r.routeKinds) } : {}),
    ...(cleanOwnAssets(r.assets).length ? { assets: cleanOwnAssets(r.assets) } : {}),
    ...(r.calendar && typeof r.calendar === 'object' ? { calendar: cleanCalendar(r.calendar) } : {}),
    ...(cleanTheme(r.theme) ? { theme: cleanTheme(r.theme)! } : {}),
    ...(Array.isArray(r.eras) && cleanEras(r.eras).length ? { eras: cleanEras(r.eras) } : {}),
    createdAt: iso(r.createdAt, now),
    updatedAt: iso(r.updatedAt, now),
  };
}

const fontSlug = (v: unknown) => (typeof v === 'string' && /^[a-z0-9-]{0,40}$/.test(v) ? v : undefined);

export function cleanTheme(raw: unknown): WorldTheme | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const t: WorldTheme = {
    ...(isId(r.background) ? { background: r.background } : {}),
    ...(typeof r.dim === 'number' && Number.isFinite(r.dim) ? { dim: Math.round(Math.min(0.95, Math.max(0.3, r.dim)) * 100) / 100 } : {}),
    ...(fontSlug(r.headingFont) !== undefined ? { headingFont: fontSlug(r.headingFont) } : {}),
    ...(fontSlug(r.bodyFont) !== undefined ? { bodyFont: fontSlug(r.bodyFont) } : {}),
    ...(r.grain === true ? { grain: true } : {}),
  };
  return Object.keys(t).length ? t : undefined;
}

export function cleanEras(raw: unknown[]): WorldEra[] {
  const out: WorldEra[] = [];
  for (const e of raw) {
    const ee = e as Record<string, unknown>;
    const name = str(ee?.name, 60);
    if (!isId(ee?.id) || !name || out.some((x) => x.id === ee.id)) continue;
    const st = ee.start as Record<string, unknown> | undefined;
    const start: DateParts | null = st && typeof st === 'object' && typeof st.y === 'number' && Number.isFinite(st.y) ? { y: Math.round(st.y), ...(typeof st.m === 'number' && Number.isFinite(st.m) ? { m: Math.max(0, Math.round(st.m)) } : {}) } : null;
    out.push({
      id: ee.id,
      name,
      ...(start ? { start } : {}),
      ...(str(ee.note, 400) ? { note: str(ee.note, 400) } : {}),
      ...(typeof ee.hue === 'number' && Number.isFinite(ee.hue) ? { hue: Math.round(((ee.hue % 360) + 360) % 360) } : {}),
      ...(cleanTheme(ee.theme) ? { theme: cleanTheme(ee.theme)! } : {}),
    });
  }
  return out.slice(0, LIMITS.eras);
}

/** A card's versions per era, cleaned (what they hold is cleaned as a card's own is). */
function cleanCardEras(raw: unknown, defs: Map<string, PropertyDef>): Record<string, CardEraVersion> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, CardEraVersion> = {};
  for (const [eraId, v] of Object.entries(raw as Record<string, unknown>).slice(0, LIMITS.eras)) {
    if (!isId(eraId) || !v || typeof v !== 'object') continue;
    const vv = v as Record<string, unknown>;
    const values: Record<string, PropertyValue> = {};
    for (const [k, x] of Object.entries(vv.values && typeof vv.values === 'object' ? (vv.values as Record<string, unknown>) : {})) {
      if (!isId(k)) continue;
      const clean = cleanValue(defs.get(k), x);
      if (clean !== undefined) values[k] = clean;
    }
    const version: CardEraVersion = {
      ...(str(vv.name, LIMITS.name) ? { name: str(vv.name, LIMITS.name) } : {}),
      ...(typeof vv.html === 'string' ? { html: vv.html.replace(/\u0000/g, '').slice(0, LIMITS.html / 2) } : {}),
      ...(typeof vv.picture === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(vv.picture) && vv.picture.length <= LIMITS.picture ? { picture: vv.picture } : {}),
      ...(Object.keys(values).length ? { values } : {}),
      ...(vv.gone === true ? { gone: true } : {}),
    };
    out[eraId] = version;
  }
  return Object.keys(out).length ? out : undefined;
}

/** A card as it is in an era: its version there over the card as it always is. */
export function cardInEra(card: Card, eraId: string | null | undefined): Card {
  const v = eraId ? card.eras?.[eraId] : undefined;
  if (!v) return card;
  return {
    ...card,
    ...(v.name ? { name: v.name } : {}),
    ...(v.html !== undefined ? { html: v.html } : {}),
    ...(v.picture ? { picture: v.picture } : {}),
    values: { ...card.values, ...(v.values ?? {}) },
  };
}

/** Whether a card has its own version in an era. */
export const hasEraVersion = (card: Pick<Card, 'eras'>, eraId: string | null | undefined) => !!eraId && !!card.eras?.[eraId];

/**
 * A change made while an era is open: into the card's version there when it has one (starting it from `fromBase` when
 * asked), else into the card as it always is.
 */
export function withChangeIn(card: Card, eraId: string | null | undefined, patch: Partial<Pick<Card, 'name' | 'html' | 'picture' | 'values'>> & { gone?: boolean }, options: { start?: boolean } = {}): Card {
  if (!eraId || (!card.eras?.[eraId] && !options.start)) {
    const { gone: _gone, ...rest } = patch;
    return { ...card, ...rest };
  }
  const was = card.eras?.[eraId] ?? {};
  const next: CardEraVersion = { ...was };
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.html !== undefined) next.html = patch.html;
  if (patch.picture !== undefined) next.picture = patch.picture;
  if (patch.values !== undefined) next.values = { ...(was.values ?? {}), ...patch.values };
  if (patch.gone !== undefined) {
    if (patch.gone) next.gone = true;
    else delete next.gone;
  }
  return { ...card, eras: { ...(card.eras ?? {}), [eraId]: next } };
}

/**
 * A card page's change while an era is open: its name, text, picture and facts go into the card's version there when it
 * has one; everything else (other names, type, where it belongs, keeping it out of sites) is the card's own.
 */
export function withPatchIn(base: Card, eraId: string | null | undefined, patch: Partial<Card>): Card {
  if (!eraId || !base.eras?.[eraId]) return { ...base, ...patch };
  const eraPart: Partial<CardEraVersion> = {};
  const rest: Partial<Card> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'name' || k === 'html' || k === 'picture' || k === 'values') (eraPart as Record<string, unknown>)[k] = v;
    else (rest as Record<string, unknown>)[k] = v;
  }
  const next: CardEraVersion = { ...base.eras[eraId], ...eraPart };
  if ('picture' in eraPart && !eraPart.picture) delete next.picture;
  return { ...base, ...rest, eras: { ...base.eras, [eraId]: next } };
}

/** The card without its version in an era (back to the card as it always is there). */
export function withoutEra(card: Card, eraId: string): Card {
  if (!card.eras?.[eraId]) return card;
  const { [eraId]: _gone, ...rest } = card.eras;
  const { eras: _all, ...base } = card;
  return Object.keys(rest).length ? { ...base, eras: rest } : base;
}

function cleanValue(def: PropertyDef | undefined, v: unknown): PropertyValue | undefined {
  if (def?.kind === 'number') {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v.replace(',', '.')) : NaN;
    return Number.isFinite(n) ? n : undefined;
  }
  if (Array.isArray(v)) {
    const list = uniq(v.map((x) => str(x, 200)).filter(Boolean)).slice(0, 40);
    return list.length ? list : undefined;
  }
  // A date stays as written: an invented calendar's dates ("412 AS", "the third moon") aren't the real calendar's.
  return str(v, LIMITS.value) || undefined;
}

/** A card as kept: `types` are the world's (to clean values by their kind); without them values are kept as given. */
export function cleanCard(raw: unknown, types: CardType[] = []): Card | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, LIMITS.name);
  if (!isId(r.id) || !isId(r.worldId) || !name || !isId(r.typeId)) return null;
  const now = new Date().toISOString();
  const defs = new Map((types.length ? propertiesOf(types, r.typeId) : []).map((p) => [p.id, p]));
  const values: Record<string, PropertyValue> = {};
  const given = r.values && typeof r.values === 'object' ? (r.values as Record<string, unknown>) : {};
  // A value for a property the type no longer has is kept too: changing the type back finds it again.
  for (const [k, v] of Object.entries(given)) {
    if (!isId(k)) continue;
    const clean = cleanValue(defs.get(k), v);
    if (clean !== undefined) values[k] = clean;
  }
  const aliases = uniq((Array.isArray(r.aliases) ? r.aliases : []).map((a) => str(a, LIMITS.alias)).filter((a) => a && a.toLowerCase() !== name.toLowerCase())).slice(0, LIMITS.aliases);
  const picture = typeof r.picture === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(r.picture) && r.picture.length <= LIMITS.picture ? r.picture : undefined;
  const unlinked = uniq((Array.isArray(r.unlinked) ? r.unlinked : []).map((a) => str(a, LIMITS.alias)).filter(Boolean)).slice(0, LIMITS.unlinked);
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'card',
    name,
    aliases,
    typeId: r.typeId,
    ...(picture ? { picture } : {}),
    values,
    html: typeof r.html === 'string' ? r.html.replace(/\u0000/g, '').slice(0, LIMITS.html) : '',
    ...(isId(r.parentId) && r.parentId !== r.id ? { parentId: r.parentId } : {}),
    ...(unlinked.length ? { unlinked } : {}),
    ...(r.archived === true ? { archived: true } : {}),
    ...(r.secret === true ? { secret: true } : {}),
    ...(cleanCardEras(r.eras, defs) ? { eras: cleanCardEras(r.eras, defs)! } : {}),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

// ---- Types ----------------------------------------------------------------------------------------------------------

export const typeOf = (world: Pick<World, 'types'>, typeId: string): CardType | undefined => world.types.find((t) => t.id === typeId);

/** A type and the types above it, nearest first. */
export function typeLine(types: CardType[], typeId: string): CardType[] {
  const out: CardType[] = [];
  let t = types.find((x) => x.id === typeId);
  while (t && !out.includes(t)) {
    out.push(t);
    t = t.parentId ? types.find((x) => x.id === t!.parentId) : undefined;
  }
  return out;
}

/** The top type a type belongs to (Kingdom → Places). */
export const topTypeOf = (types: CardType[], typeId: string): CardType | undefined => {
  const line = typeLine(types, typeId);
  return line[line.length - 1];
};

/** A type and every type under it. */
export function typeAndBelow(types: CardType[], typeId: string): Set<string> {
  const out = new Set([typeId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of types) {
      if (t.parentId && out.has(t.parentId) && !out.has(t.id)) {
        out.add(t.id);
        grew = true;
      }
    }
  }
  return out;
}

/** A card's properties: its type's own, after those its parent types give (a Kingdom has what every Place has). */
export function propertiesOf(types: CardType[], typeId: string): PropertyDef[] {
  const out: PropertyDef[] = [];
  for (const t of typeLine(types, typeId).reverse()) for (const p of t.properties) if (!out.some((x) => x.id === p.id)) out.push(p);
  return out;
}

/** The colour (a CSS value) of a card's type. */
export const typeColor = (types: CardType[], typeId: string) => TYPE_COLOR_VAR[types.find((t) => t.id === typeId)?.color ?? 'grey'];

// ---- Who may do what ------------------------------------------------------------------------------------------------

export type Access = 'owner' | WorldRole;

export function accessOf(world: Pick<World, 'ownerId' | 'members'>, personId: string): Access | null {
  if (world.ownerId === personId) return 'owner';
  return world.members.find((m) => m.personId === personId)?.role ?? null;
}
export const canEditWorld = (world: Pick<World, 'ownerId' | 'members'>, personId: string) => {
  const a = accessOf(world, personId);
  return a === 'owner' || a === 'admin' || a === 'editor';
};
export const canShareWorld = (world: Pick<World, 'ownerId' | 'members'>, personId: string) => {
  const a = accessOf(world, personId);
  return a === 'owner' || a === 'admin';
};

// ---- Small helpers --------------------------------------------------------------------------------------------------

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** Initials for a card without a picture ("Mira Vell" → "MV", "The Salt Ledger" → "SL"). */
export function initialsOf(name: string): string {
  const words = name.replace(/^(the|a|an)\s+/i, '').split(/[\s-]+/).filter(Boolean);
  const letters = (words.length > 1 ? [words[0]!, words[words.length - 1]!] : words).map((w) => [...w][0] ?? '');
  return letters.join('').toUpperCase() || '?';
}

/** Words that can't be a card's name or alias on their own: they'd link everywhere. */
export const COMMON_WORDS = new Set(
  'a an and are as at be but by for from had has have he her his i if in is it its me my no not of on or our she so that the their them then there they this to up was we were what when where which who will with you your yes one two all any can do did does go got just like man men new now old out see she some time very way well woman women'.split(' '),
);
