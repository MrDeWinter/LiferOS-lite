import { htmlToMarkdown } from '../connector/markdown';
import { dateName, cleanCalendar, DEFAULT_CALENDAR } from './calendar';
import { isCard, isChapter, isJourney, isLanguage, isMap, isSite, isStory, isTimeline, isTree } from './items';
import { cleanWorld, newId, topTypeOf, typeOf, propertiesOf, type World } from './model';
import { eventName } from './timelines';
import { stopName } from './journeys';
import { chapterHeads, chaptersOf, draftOf } from './writing';
import { createWorld, putWorldFile, putWorldItems, saveWorld, worldById, worldFileBlob, worldsState } from './store';

/**
 * A world as a zip: every card, story, map, timeline, family and language as Markdown to read anywhere,
 * world.json with everything as LiferOS keeps it, and (if asked) the world's pictures, sounds and fonts. LiferOS
 * brings such a zip back in as a new world, with new ids for everything (so it never collides with the one it came
 * from). Members, owners and published sites' passwords are never in it.
 */

export const WORLD_ZIP_FORMAT = 'liferos-world';

const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled';
// A file id in a field, or inside saved text (a voice memo: `data-world-memo=\"file-…\"` once it is JSON).
const FILE_ID = /\\?"(file-[a-z0-9]{6,})\\?"/g;
const EXT: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/webm': 'webm', 'font/ttf': 'ttf', 'font/otf': 'otf', 'font/woff': 'woff', 'font/woff2': 'woff2' };

/** Unique names in a folder ("Mira", "Mira (2)"). */
function namer() {
  const used = new Set<string>();
  return (folder: string, name: string, ext = 'md') => {
    let base = `${folder}/${safeName(name)}`;
    for (let i = 2; used.has(`${base}.${ext}`.toLowerCase()); i += 1) base = `${folder}/${safeName(name)} (${i})`;
    used.add(`${base}.${ext}`.toLowerCase());
    return `${base}.${ext}`;
  };
}

export interface ZipReport {
  cards: number;
  stories: number;
  chapters: number;
  maps: number;
  files: number;
  missingFiles: number;
}

/** The world as a zip, as it is now. */
export async function worldZip(worldId: string, options: { media: boolean }): Promise<{ blob: Blob; name: string; report: ZipReport }> {
  const world = worldById(worldId);
  if (!world) throw new Error('That world isn’t here any more.');
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  const root = safeName(world.name);
  const dir = zip.folder(root)!;
  const items = worldsState().items.filter((i) => i.worldId === worldId);
  const name = namer();
  const cal = world.calendar ? cleanCalendar(world.calendar) : DEFAULT_CALENDAR;
  const cards = items.filter(isCard);
  const cardName = (id: string) => cards.find((c) => c.id === id)?.name;
  const yaml = (v: string) => (/^[\w .,'’-]+$/.test(v) ? v : JSON.stringify(v));

  for (const c of cards) {
    const type = typeOf(world, c.typeId);
    const top = topTypeOf(world.types, c.typeId);
    const facts: string[] = [];
    for (const p of propertiesOf(world.types, c.typeId)) {
      const v = c.values[p.id];
      if (v === undefined || v === '') continue;
      const text = p.kind === 'reference' ? (Array.isArray(v) ? v : [String(v)]).map((id) => cardName(id) ?? id).join(', ') : Array.isArray(v) ? v.join(', ') : String(v);
      facts.push(`${yaml(p.name)}: ${yaml(text)}`);
    }
    const front = ['---', `type: ${yaml(type?.name ?? 'Card')}`, ...(c.aliases.length ? [`aliases: [${c.aliases.map(yaml).join(', ')}]`] : []), ...(c.parentId && cardName(c.parentId) ? [`part of: ${yaml(cardName(c.parentId)!)}`] : []), ...facts, ...(c.archived ? ['archived: true'] : []), '---'];
    dir.file(name(`cards/${safeName(top?.plural ?? type?.plural ?? 'Cards')}`, c.name), `${front.join('\n')}\n\n# ${c.name}\n\n${htmlToMarkdown(c.html)}\n`);
  }
  let chapterCount = 0;
  for (const s of items.filter(isStory)) {
    const chapters = chaptersOf(s, items.filter(isChapter));
    const heads = chapterHeads(chapters);
    dir.file(name(`stories/${safeName(s.name)}`, '_About'), `# ${s.name}\n\n${s.blurb ?? ''}\n`);
    chapters.forEach((ch, i) => {
      chapterCount += 1;
      dir.file(name(`stories/${safeName(s.name)}`, `${String(i + 1).padStart(2, '0')} ${heads.get(ch.id)}${ch.title ? ` - ${ch.title}` : ''}`), `# ${heads.get(ch.id)}: ${ch.title}\n\n${htmlToMarkdown(draftOf(ch).html)}\n`);
    });
  }
  for (const m of items.filter(isMap)) {
    const lines = m.pins.map((p) => `- ${p.cardId ? cardName(p.cardId) ?? 'A card' : p.name ?? 'A pin'} (${Math.round(p.x)}, ${Math.round(p.y)})`);
    dir.file(name('maps', m.name), `# ${m.name}\n\nA map ${m.picture.width} by ${m.picture.height}. Its picture is media/${m.picture.fileId} when the media came with this zip.\n\n## Places\n\n${lines.join('\n') || 'None.'}\n`);
  }
  for (const t of items.filter(isTimeline)) {
    const rows = [...t.events.map((e) => ({ at: e.at, text: `- ${dateName(cal, e.at)}: ${eventName(e, cardName)}${e.description ? ` — ${e.description}` : ''}` })), ...t.ages.map((a) => ({ at: a.start, text: `- ${dateName(cal, a.start)} to ${dateName(cal, a.end)}: **${a.name}**${a.description ? ` — ${a.description}` : ''}` }))];
    dir.file(name('timelines', t.name), `# ${t.name}\n\n${rows.map((r) => r.text).join('\n') || 'Nothing on it yet.'}\n`);
  }
  for (const t of items.filter(isTree)) {
    const v = t.versions[0];
    const nodeName = (id: string) => {
      const n = v?.nodes.find((x) => x.id === id);
      return n ? (n.cardId ? cardName(n.cardId) : n.name) ?? 'Someone' : 'Someone';
    };
    const ties = (v?.ties ?? []).map((x) => `- ${nodeName(x.from)} — ${x.label || t.tieKinds.find((k) => k.id === x.kindId)?.name || 'tied to'} — ${nodeName(x.to)}`);
    dir.file(name('families and groups', t.name), `# ${t.name}\n\n${ties.join('\n') || 'Nobody yet.'}\n`);
  }
  const mapsById = new Map(items.filter(isMap).map((m) => [m.id, m]));
  for (const j of items.filter(isJourney)) {
    const stops = j.stops.map((s, i) => `- ${stopName(s, { mapsById, cardName }, i)}${s.when ? ` (${dateName(cal, s.when)})` : ''}, on ${mapsById.get(s.mapId)?.name ?? 'a map'}${s.note ? ` — ${s.note}` : ''}`);
    const whose = j.cardId && cardName(j.cardId) ? `${cardName(j.cardId)}’s journey.\n\n` : '';
    dir.file(name('journeys', j.name), `# ${j.name}\n\n${whose}${stops.join('\n') || 'No stops yet.'}\n`);
  }
  for (const l of items.filter(isLanguage)) {
    const words = [...l.words].sort((a, b) => a.word.localeCompare(b.word)).map((w) => `- **${w.word}**${w.pronunciation ? ` /${w.pronunciation}/` : ''}${w.kind ? ` (${w.kind})` : ''}: ${w.meaning}${w.notes ? ` — ${w.notes}` : ''}`);
    dir.file(name('languages', l.name), `# ${l.name}\n\n${l.about ?? ''}\n\n${words.join('\n')}\n`);
  }

  // The world itself, as LiferOS keeps it, without who it's shared with.
  const { members: _m, ownerId: _o, ...plainWorld } = world;
  const kept = items.filter((i) => !isSite(i));
  const json = JSON.stringify(kept);
  const fileIds = new Set<string>([...json.matchAll(FILE_ID)].map((m) => m[1]!));
  if (world.theme?.background) fileIds.add(world.theme.background);
  for (const e of world.eras ?? []) if (e.theme?.background) fileIds.add(e.theme.background);
  // The world's own map assets.
  for (const a of world.assets ?? []) fileIds.add(a.fileId);
  const files: { id: string; type: string; path: string }[] = [];
  let missing = 0;
  if (options.media) {
    for (const id of fileIds) {
      const blob = await worldFileBlob(worldId, id).catch(() => null);
      if (!blob) {
        missing += 1;
        continue;
      }
      const path = `media/${id}.${EXT[blob.type] ?? 'bin'}`;
      dir.file(path, blob);
      files.push({ id, type: blob.type, path });
    }
  }
  dir.file('world.json', JSON.stringify({ format: WORLD_ZIP_FORMAT, version: 1, exportedAt: new Date().toISOString(), world: plainWorld, items: kept, files }, null, 1));
  dir.file('README.md', `# ${world.name}\n\n${world.description}\n\nExported from LiferOS on ${new Date().toLocaleDateString()}. The Markdown files are to read anywhere; world.json is the whole world as LiferOS keeps it${options.media ? ', and media/ its pictures, sounds and fonts' : ' (its pictures, sounds and fonts weren’t included)'}. To bring it back into LiferOS: Pages → Worlds → New world → From a LiferOS zip.\n`);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, name: `${root}.zip`, report: { cards: cards.length, stories: items.filter(isStory).length, chapters: chapterCount, maps: items.filter(isMap).length, files: files.length, missingFiles: missing } };
}

// ---- Bringing a world back ------------------------------------------------------------------------------------------

export interface WorldArchive {
  world: Partial<World> & { name: string };
  items: unknown[];
  files: { id: string; type: string; blob: Blob }[];
}

/** Reads a LiferOS world zip. */
export async function readWorldZip(file: Blob): Promise<WorldArchive> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file).catch(() => {
    throw new Error('That isn’t a zip LiferOS can open.');
  });
  const entry = Object.values(zip.files).find((f) => !f.dir && /(^|\/)world\.json$/.test(f.name));
  if (!entry) throw new Error('That zip has no world.json: it isn’t a world LiferOS exported. (Notes from Obsidian or Notion come in with Import notes.)');
  const base = entry.name.replace(/world\.json$/, '');
  let data: { format?: string; world?: World; items?: unknown[]; files?: { id: string; type: string; path: string }[] };
  try {
    data = JSON.parse(await entry.async('string'));
  } catch {
    throw new Error('Its world.json couldn’t be read.');
  }
  if (data.format !== WORLD_ZIP_FORMAT || !data.world?.name || !Array.isArray(data.items)) throw new Error('Its world.json isn’t a LiferOS world.');
  const files: WorldArchive['files'] = [];
  for (const f of data.files ?? []) {
    const z = zip.file(`${base}${f.path}`);
    if (z && /^file-[a-z0-9]{6,}$/.test(f.id)) files.push({ id: f.id, type: f.type, blob: new Blob([await z.async('arraybuffer')], { type: f.type }) });
  }
  return { world: data.world, items: data.items, files };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every old id written as a new one, wherever it's written (in links, references, pins…). */
export function remapIds(json: string, ids: Map<string, string>): string {
  if (!ids.size) return json;
  const re = new RegExp(`(?<![A-Za-z0-9_.:-])(${[...ids.keys()].sort((a, b) => b.length - a.length).map(escapeRe).join('|')})(?![A-Za-z0-9_.:-])`, 'g');
  return json.replace(re, (m) => ids.get(m) ?? m);
}

/** Makes a new world from an archive: new ids for it, its items and its files. Answers the new world. */
export async function importWorldArchive(archive: WorldArchive, onStage?: (s: string) => void): Promise<World> {
  const say = onStage ?? (() => {});
  const fresh = await createWorld({ name: archive.world.name, genre: archive.world.genre ?? 'other', description: archive.world.description, hue: archive.world.hue });
  const ids = new Map<string, string>();
  if (typeof archive.world.id === 'string') ids.set(archive.world.id, fresh.id);
  for (const raw of archive.items) {
    const r = raw as { id?: unknown; kind?: unknown };
    if (typeof r?.id === 'string') ids.set(r.id, newId(typeof r.kind === 'string' ? r.kind : 'card'));
  }
  say(archive.files.length ? `Copying ${archive.files.length} pictures and sounds…` : 'Making the world…');
  for (const f of archive.files) ids.set(f.id, await putWorldFile(fresh.id, f.blob));
  const world = cleanWorld(JSON.parse(remapIds(JSON.stringify({ ...archive.world, id: fresh.id, ownerId: fresh.ownerId, members: [], createdAt: fresh.createdAt }), ids)));
  if (world) await saveWorld({ ...world, ownerId: fresh.ownerId, members: [] });
  say(`Bringing in ${archive.items.length} cards and the rest…`);
  const items = archive.items
    .map((raw) => JSON.parse(remapIds(JSON.stringify(raw), ids)) as Record<string, unknown>)
    .filter((r) => r.kind !== 'site')
    .map((r) => ({ ...r, worldId: fresh.id }));
  // Cards first (the rest links to them), then everything else.
  const order = (r: Record<string, unknown>) => (r.kind === undefined || r.kind === 'card' ? 0 : r.kind === 'story' ? 2 : r.kind === 'chapter' ? 3 : 1);
  const n = await putWorldItems(fresh.id, items.sort((a, b) => order(a) - order(b)), (done) => done % 25 === 0 && say(`Brought in ${done} of ${items.length}…`));
  say(`Brought in ${n} of ${items.length}.`);
  return worldById(fresh.id) ?? fresh;
}
