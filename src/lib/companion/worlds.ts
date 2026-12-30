import type { PersonId } from '../../types';
import { mapPicture } from '../images';
import { loadOwnAssets } from '../worlds/ownAssets';
import { htmlToMarkdown, markdownToHtml } from '../connector/markdown';
import { propertiesShown } from '../connector/worlds';
import { cardTexts, mentionsOf } from '../worlds/backlinks';
import { canEditWorld, typeOf, type Card, type World } from '../worlds/model';
import { buildNameIndex, htmlToText, suggestedAliases } from '../worlds/names';
import { buildingOf, groupBuildings, storeyLabel } from '../worlds/buildings';
import { cardById, cardsOf, chapterById, chaptersOfStory, journeysOfWorld, mapById, mapsOf, putWorldFile, saveCard, storiesOf, worldById, worldFileBlob, worldsState } from '../worlds/store';
import { chapterHeads, chaptersOf, draftOf } from '../worlds/writing';
import { transcribeRecording } from '../worlds/dictation';
import { renderMapPicture } from '../worlds/mapExport';
import { assetById } from '../worlds/mapAssets';
import { INSIDE_KINDS } from '../worlds/inside';
import { firstTime } from './workspace';
import { isCompanionHost } from './native';
import type { CompanionJob } from './answers';

/**
 * Worlds on LiferCompanion (Stage 8, Workspace → Worlds): the person's story worlds to read away from the desk (cards
 * by type with their facts, text and pictures, maps with their pins, stories' chapters as Markdown) and to catch an idea
 * in: a new card, a note added to a card, or a voice memo (the phone records it; this window keeps the sound with the
 * world and Whisper here writes down its words after answering, so the phone isn't kept waiting). Everything goes
 * through Worlds' own store with the person's rights, and a capture sent twice is made once (the phone's id for it).
 */

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const safeId = (v: unknown) => text(v, 60).replace(/[^A-Za-z0-9_-]/g, '');
const escAttr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const escText = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));
/** What the phone is sent of a map's picture, at most. */
const PHONE_MAP_SIDE = 1600;
/** A memo from the phone: 10 minutes of speech is far below this. */
const MAX_MEMO_BYTES = 12 * 1024 * 1024;

export const WORLDS_OPS = new Set(['worlds', 'world', 'world-card', 'world-map', 'world-chapter', 'world-capture', 'world-memo']);

async function ready(): Promise<void> {
  for (let waited = 0; waited < 5000; waited += 100) {
    if (worldsState().status === 'ready') return;
    await wait(100);
  }
  throw Object.assign(new Error('Worlds are still opening. Try again in a moment.'), { code: 'closed' });
}

function worldOf(id: unknown): World {
  const w = worldById(text(id, 80));
  if (!w) throw new Error('That world isn’t here any more, or it’s no longer shared with you.');
  return w;
}

function cardOf(id: unknown): { card: Card; world: World } {
  const card = cardById(text(id, 80));
  if (!card || card.archived) throw new Error('That card isn’t in the world any more.');
  return { card, world: worldOf(card.worldId) };
}

const firstLine = (html: string) => htmlToText(html).split('\n').find((l) => l.trim())?.slice(0, 140) ?? '';

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function home(personId: PersonId) {
  return {
    worlds: worldsState().worlds.map((w) => ({
      id: w.id,
      name: w.name,
      line: w.description ?? '',
      genre: w.genre,
      hue: w.hue,
      yours: w.ownerId === personId,
      mayChange: canEditWorld(w, personId),
      cards: cardsOf(w.id).filter((c) => !c.archived).length,
      maps: mapsOf(w.id).length,
      stories: storiesOf(w.id).length,
    })),
  };
}

function worldView(world: World, personId: PersonId) {
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  return {
    world: { id: world.id, name: world.name, line: world.description ?? '', hue: world.hue, mayChange: canEditWorld(world, personId) },
    types: world.types.map((t) => ({ id: t.id, name: t.name, plural: t.plural, color: t.color, icon: t.icon, parentId: t.parentId ?? null })),
    cards: [...cards].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name, typeId: c.typeId, line: firstLine(c.html), hasPicture: !!c.picture })),
    // A building's floors as one entry, opening on its ground floor, with each floor to go to.
    maps: groupBuildings(mapsOf(world.id)).map((e) =>
      e.kind === 'map'
        ? { id: e.map.id, name: e.map.name, pins: e.map.pins.length, thumb: e.map.thumb ?? '', floors: [] }
        : { id: e.entry.id, name: e.name, pins: e.storeys.reduce((n, s) => n + s.pins.length, 0), thumb: e.entry.thumb ?? '', floors: [...e.storeys].reverse().map((s) => ({ id: s.id, name: storeyLabel(s, e.name) })) },
    ),
    stories: storiesOf(world.id).map((s) => {
      const chapters = chaptersOf(s, chaptersOfStory(s.id));
      const heads = chapterHeads(chapters);
      return { id: s.id, name: s.name, blurb: s.blurb ?? '', chapters: chapters.map((c) => ({ id: c.id, head: heads.get(c.id) ?? '', title: c.title, words: draftOf(c).words })) };
    }),
  };
}

function cardView(card: Card, world: World) {
  const cards = cardsOf(world.id).filter((c) => !c.archived);
  const mentioned = mentionsOf(card.id, cards, world.types, buildNameIndex(cards), cardTexts(cards)).slice(0, 30);
  const facts = Object.entries(propertiesShown(world, card)).map(([label, v]) => ({ label, value: Array.isArray(v) ? v.join(', ') : String(v) }));
  return {
    card: {
      id: card.id,
      name: card.name,
      aliases: card.aliases,
      type: typeOf(world, card.typeId)?.name ?? '',
      typeId: card.typeId,
      facts,
      markdown: htmlToMarkdown(card.html),
      picture: card.picture ?? '',
      partOf: card.parentId ? (cardById(card.parentId)?.name ?? '') : '',
      inside: cards.filter((c) => c.parentId === card.id).map((c) => ({ id: c.id, name: c.name })),
      mentionedIn: [...new Set(mentioned.map((m) => m.fromId))].map((id) => ({ id, name: cardById(id)?.name ?? '' })).filter((m) => m.name),
      updatedAt: card.updatedAt,
    },
    mayChange: canEditWorld(world, worldsState().personId ?? ''),
  };
}

async function mapView(id: unknown) {
  const map = mapById(text(id, 80));
  if (!map) throw new Error('That map isn’t in the world any more.');
  // The map as LiferOS draws it (its style, regions, decorations, labels and furniture), without pins: the phone draws those.
  const world = worldById(map.worldId);
  // The world's own assets are read first, so the phone's picture has them.
  if (world) await loadOwnAssets(world);
  const drawn = world
    ? await renderMapPicture(map, { world, byId: new Map(cardsOf(map.worldId).map((c) => [c.id, c])), mapsById: new Map(mapsOf(map.worldId).map((m) => [m.id, m])), journeys: journeysOfWorld(map.worldId) }, 1, { pins: false }).catch(() => null)
    : null;
  const blob = drawn ?? (await worldFileBlob(map.worldId, map.picture.fileId));
  let picture: { type: string; data: string; width: number; height: number } | null = null;
  if (blob) {
    const small = await mapPicture(blob, PHONE_MAP_SIDE, 64);
    picture = { type: small.blob.type, data: await blobToBase64(small.blob), width: small.width, height: small.height };
  }
  const nameOf = (p: (typeof map.pins)[number]) => (p.cardId ? cardById(p.cardId)?.name : undefined) ?? p.name ?? (p.mapId ? mapById(p.mapId)?.name : undefined) ?? '';
  // Placed assets that hold things, have a link or lead into a map: the person's own, so all of what's
  // inside, each saying who readers of a site would see it; a lock by its hint, never its word.
  let pictures = 0;
  const thingPicture = async (fileId: string) => {
    if (pictures >= 12) return null;
    const b = await worldFileBlob(map.worldId, fileId).catch(() => null);
    if (!b) return null;
    pictures += 1;
    if (b.type === 'image/svg+xml') return null;
    const small = await mapPicture(b, 700, 1).catch(() => null);
    return small ? { type: small.blob.type, data: await blobToBase64(small.blob) } : null;
  };
  const spots = [];
  for (const d of map.decorations ?? []) {
    if (!d.inside?.length && !d.url && !d.mapId && !d.cardId) continue;
    const things = [];
    for (const t of d.inside ?? []) {
      things.push({
        title: t.title,
        kind: INSIDE_KINDS.find((k) => k.id === t.kind)?.name ?? 'A note',
        text: t.text ?? '',
        readers: t.show,
        cardId: t.cardId ?? null,
        picture: t.picture ? await thingPicture(t.picture) : null,
      });
    }
    spots.push({
      x: d.x,
      y: d.y,
      name: d.name || (d.cardId ? cardById(d.cardId)?.name : undefined) || assetById(d.asset)?.name || 'A placed asset',
      cardId: d.cardId ?? null,
      mapId: d.mapId ?? null,
      url: d.url ?? null,
      locked: !!d.lock,
      hint: d.lock?.hint ?? '',
      things,
    });
    if (spots.length >= 200) break;
  }
  const building = buildingOf(mapsOf(map.worldId), map.id);
  return {
    map: {
      id: map.id,
      name: map.name,
      floors: building ? [...building.storeys].reverse().map((s) => ({ id: s.id, name: storeyLabel(s, building.name) })) : [],
      width: map.picture.width,
      height: map.picture.height,
      pins: map.pins.map((p) => ({ x: p.x, y: p.y, name: nameOf(p), cardId: p.cardId ?? null, mapId: p.mapId ?? null })).filter((p) => p.name),
      spots,
    },
    picture,
  };
}

function chapterView(id: unknown) {
  const ch = chapterById(text(id, 80));
  if (!ch) throw new Error('That chapter isn’t in the story any more.');
  const d = draftOf(ch);
  return { chapter: { id: ch.id, title: ch.title, label: ch.label ?? '', markdown: htmlToMarkdown(d.html), words: d.words } };
}

/** A new card (its id from the phone's id for it), or words added to the end of a card. */
async function capture(job: CompanionJob, personId: PersonId) {
  const a = job.args;
  const words = text(a.markdown, 50_000).trim();
  if (a.cardId) {
    const { card, world } = cardOf(a.cardId);
    if (!canEditWorld(world, personId)) throw new Error(`${world.name} is shared with you to view only.`);
    if (!words) throw new Error('There’s nothing to add.');
    if (!firstTime(personId, a.opId)) return cardView(card, world);
    const next = await saveCard({ ...card, html: `${card.html}${markdownToHtml(words)}` });
    return cardView(next, world);
  }
  const world = worldOf(a.worldId);
  if (!canEditWorld(world, personId)) throw new Error(`${world.name} is shared with you to view only.`);
  const id = `card-phone-${safeId(a.opId) || Date.now().toString(36)}`;
  const there = cardById(id);
  if (there) return cardView(there, world);
  const type = world.types.find((t) => t.id === text(a.typeId, 80)) ?? world.types[0];
  if (!type) throw new Error(`${world.name} has no card types yet. Add one on the computer first.`);
  const name = text(a.name, 120).trim();
  if (!name) throw new Error('A card needs a name.');
  const card = await saveCard({ id, worldId: world.id, name, typeId: type.id, aliases: suggestedAliases(name, type.icon === 'user' || /character|person/i.test(type.name)), html: words ? markdownToHtml(words) : (type.template ?? ''), values: {} });
  return cardView(card, world);
}

/** Whisper writes down a memo's words after the phone has its answer, then the words go on the memo. */
async function transcribeLater(cardId: string, fileId: string, blob: Blob) {
  try {
    const said = await transcribeRecording(blob);
    if (!said) return;
    const card = cardById(cardId);
    if (!card) return;
    const re = new RegExp(`<div([^>]*\\bdata-world-memo="${fileId}"[^>]*)>[^<]*</div>`);
    if (!re.test(card.html)) return;
    const html = card.html.replace(re, (_m, attrs: string) => `<div${attrs.replace(/\s*data-said="[^"]*"/, '')} data-said="${escAttr(said)}">Voice memo: ${escText(said)}</div>`);
    await saveCard({ ...card, html });
  } catch {
    // The recording is kept; its words can be written down on the computer (the memo shows it has none).
  }
}

/** A voice memo from the phone, on a card (or on a new card it names). */
async function memo(job: CompanionJob, personId: PersonId) {
  const a = job.args;
  // Sent as `files` (the relay takes 5.6 MB of files in a question, and 256 KB otherwise).
  const f = (Array.isArray(a.files) ? a.files[0] : a.file) as { type?: unknown; data?: unknown } | undefined;
  const data = text(f?.data, 20_000_000);
  const type = text(f?.type, 60).toLowerCase() || 'audio/mp4';
  if (!data || !type.startsWith('audio/')) throw new Error('The memo’s recording didn’t come with it.');
  const bytes = bytesOf(data);
  if (bytes.length > MAX_MEMO_BYTES) throw new Error('That memo is too long to keep (about 10 minutes at most).');
  let target: { card: Card; world: World };
  if (a.cardId) target = cardOf(a.cardId);
  else {
    const made = await capture({ ...job, args: { ...a, markdown: '' } }, personId);
    target = cardOf(made.card.id);
  }
  const { card, world } = target;
  if (!canEditWorld(world, personId)) throw new Error(`${world.name} is shared with you to view only.`);
  const opKey = `memo:${safeId(a.opId)}`;
  if (a.opId && !firstTime(personId, opKey)) return cardView(cardById(card.id) ?? card, world);
  const blob = new Blob([bytes], { type });
  const fileId = await putWorldFile(world.id, blob);
  const seconds = Math.max(0, Math.min(3600, Math.round(Number(a.seconds) || 0)));
  const html = `${card.html}<div data-world-memo="${fileId}" data-seconds="${seconds}" data-at="${new Date().toISOString()}">Voice memo</div>`;
  const next = await saveCard({ ...card, html });
  // On the phone's own LiferOS (the computer out of reach) Whisper isn't run: the memo offers it on the computer.
  if (!isCompanionHost()) void transcribeLater(next.id, fileId, blob);
  return cardView(next, world);
}

export async function answerWorlds(job: CompanionJob, personId: PersonId): Promise<unknown> {
  await ready();
  const a = job.args;
  switch (job.op) {
    case 'worlds':
      return home(personId);
    case 'world':
      return worldView(worldOf(a.id), personId);
    case 'world-card': {
      const { card, world } = cardOf(a.id);
      return cardView(card, world);
    }
    case 'world-map':
      return mapView(a.id);
    case 'world-chapter':
      return chapterView(a.id);
    case 'world-capture':
      return capture(job, personId);
    case 'world-memo':
      return memo(job, personId);
    default:
      throw new Error('This LiferOS doesn’t know that yet.');
  }
}
