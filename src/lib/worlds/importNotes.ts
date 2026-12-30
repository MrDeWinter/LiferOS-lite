import type { CardType, World } from './model';

/**
 * Bringing notes in as a world's cards: an Obsidian vault or a Notion export (a zip or a folder), or any
 * folder of Markdown. Pure: reading the files into a plan (one card per note, its folder suggesting its type, a
 * note inside another's folder becoming part of it, its fields as the card's properties, its pictures, its links),
 * for the author to approve before anything is made (WorldTransfer.tsx makes the cards).
 */

export interface NoteFile {
  /** Its path in the vault or export ("Places/Saltmarch.md"). */
  path: string;
  /** Its text, for Markdown and CSV files. */
  text?: string;
}

export interface PlannedNote {
  path: string;
  name: string;
  /** The top folder it's in ('' at the top), which decides its type. */
  folder: string;
  /** The note it's part of (by path). */
  parentPath?: string;
  aliases: string[];
  /** Its own fields (frontmatter, Notion's properties, a database's columns), in order. */
  fields: [string, string][];
  /** Its text as Markdown, pictures written `![](picture:<path>)`. */
  body: string;
  /** Pictures it shows (paths in the vault), in order. */
  pictures: string[];
  /** Its type, when its fields say one. */
  typeHint?: string;
}

export interface NotePlan {
  source: 'obsidian' | 'notion' | 'markdown';
  notes: PlannedNote[];
  folders: { folder: string; count: number; typeId: string | null }[];
  /** Pictures in the files that notes show. */
  pictures: string[];
  /** Files left out (not notes or pictures), for saying so. */
  ignored: number;
}

const NOTION_ID = /\s[0-9a-f]{32}$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const SKIP_FIELDS = new Set(['aliases', 'alias', 'cssclass', 'cssclasses', 'publish', 'position']);

/** A file's name without its folder, extension or Notion's id. */
export function noteName(path: string): string {
  const file = path.split('/').pop() ?? path;
  return file.replace(/\.[a-z0-9]+$/i, '').replace(NOTION_ID, '').trim();
}
const folderOf = (path: string) => path.split('/').slice(0, -1).join('/');
const clean = (s: string) => s.replace(NOTION_ID, '').trim();

/** A YAML frontmatter block, read simply: `key: value`, `key: [a, b]`, and `key:` followed by `- item` lines. */
export function readFrontmatter(text: string): { fields: [string, string | string[]][]; rest: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { fields: [], rest: text };
  const fields: [string, string | string[]][] = [];
  let listKey: string | null = null;
  for (const line of m[1]!.split(/\r?\n/)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && listKey) {
      const at = fields.findIndex(([k]) => k === listKey);
      const v = item[1]!.replace(/^["']|["']$/g, '').trim();
      if (at >= 0) fields[at] = [listKey, [...(Array.isArray(fields[at]![1]) ? (fields[at]![1] as string[]) : []), v]];
      continue;
    }
    const kv = /^([^:#][^:]{0,60}):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1]!.trim();
    const raw = kv[2]!.trim();
    if (!raw) {
      listKey = key;
      fields.push([key, []]);
      continue;
    }
    listKey = null;
    const list = /^\[(.*)\]$/.exec(raw);
    fields.push([key, list ? list[1]!.split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean) : raw.replace(/^["']|["']$/g, '')]);
  }
  return { fields, rest: text.slice(m[0].length) };
}

/** Notion's page: "# Title", then "Property: value" lines until the first empty line. */
function readNotionProperties(text: string): { fields: [string, string][]; rest: string } {
  const lines = text.split(/\r?\n/);
  let i = 0;
  while (i < lines.length && !lines[i]!.trim()) i += 1;
  if (!/^#\s+/.test(lines[i] ?? '')) return { fields: [], rest: text };
  const title = i;
  i += 1;
  while (i < lines.length && !lines[i]!.trim()) i += 1;
  const fields: [string, string][] = [];
  let j = i;
  for (; j < lines.length; j += 1) {
    const kv = /^([A-Z\p{Lu}][^:]{0,40}):\s+(.+)$/u.exec(lines[j]!);
    if (!kv) break;
    fields.push([kv[1]!.trim(), kv[2]!.trim()]);
  }
  if (!fields.length) return { fields: [], rest: text };
  return { fields, rest: [lines[title], '', ...lines.slice(j)].join('\n') };
}

/** A CSV's rows as objects by its header (Notion's databases). */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const t = text.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i]!;
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** A path written in a note, resolved from the note's folder (relative paths, Notion's encoded spaces). */
function resolvePath(from: string, target: string, all: Set<string>, byFileName: Map<string, string>): string | null {
  let t = target.trim().replace(/^<|>$/g, '');
  try {
    t = decodeURIComponent(t);
  } catch {
    // written plainly
  }
  t = t.replace(/[?#].*$/, '');
  const parts = [...folderOf(from).split('/').filter(Boolean), ...t.split('/')];
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.' && p) out.push(p);
  }
  const joined = out.join('/');
  if (all.has(joined)) return joined;
  if (all.has(t)) return t;
  // Obsidian writes just the file name, wherever it is.
  return byFileName.get((t.split('/').pop() ?? t).toLowerCase()) ?? null;
}

/** Links and pictures as a card's Markdown: [[links]] become their words (names link by themselves), pictures picture:<path>. */
export function convertLinks(markdown: string, from: string, all: Set<string>, byFileName: Map<string, string>): { body: string; pictures: string[] } {
  const pictures: string[] = [];
  const picture = (target: string, alt = '') => {
    const path = resolvePath(from, target.split('|')[0]!, all, byFileName);
    if (!path || !PICTURE.test(path)) return alt ? alt : '';
    if (!pictures.includes(path)) pictures.push(path);
    return `![${alt.replace(/[[\]]/g, '')}](picture:${encodeURIComponent(path)})`;
  };
  let body = markdown
    // ![[picture.png]] and ![[picture.png|300]]
    .replace(/!\[\[([^\]]+)\]\]/g, (_a, t: string) => (PICTURE.test(t.split('|')[0]!) ? picture(t) : ''))
    // [[Target]], [[Target|Shown]], [[Target#Heading]]
    .replace(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_a, target: string, shown?: string) => clean(shown ?? noteName(target)))
    // ![alt](path.png) on the computer
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (all2, alt: string, target: string) => (/^https?:/i.test(target) ? all2 : picture(target, alt)))
    // [Text](Other note.md) in Notion's exports
    .replace(/\[([^\]]+)\]\(([^)]+\.md)\)/gi, (_a, text: string) => clean(text));
  body = body.replace(/\n{3,}/g, '\n\n');
  return { body, pictures };
}

/** Guesses which of the world's types a folder's notes are, from its name. */
export function typeForFolder(folder: string, types: CardType[]): string | null {
  const f = folder.toLowerCase().replace(NOTION_ID, '').trim();
  if (!f) return null;
  const tops = types.filter((t) => !t.parentId);
  const exact = types.find((t) => [t.name, t.plural].some((n) => n.toLowerCase() === f || n.toLowerCase() === f.replace(/s$/, '')));
  if (exact) return exact.id;
  const like: [RegExp, RegExp][] = [
    [/character|people|person|npc|cast|who/, /charac|person|people/i],
    [/place|location|cit(y|ies)|town|region|geograph|map|where/, /place|location|settlement|region/i],
    [/faction|organi[sz]ation|group|guild|house|nation|clan/, /group|faction|organi/i],
    [/item|thing|artifact|artefact|object|relic|weapon/, /thing|item|artifact|relic/i],
    [/event|history|war|battle|when/, /event/i],
    [/creature|monster|species|beast|race/, /creature|species/i],
    [/magic|spell|religion|god|lore|myth/, /magic|lore|religion|myth/i],
  ];
  for (const [folderWords, typeWords] of like) {
    if (folderWords.test(f)) {
      const t = tops.find((x) => typeWords.test(x.name)) ?? types.find((x) => typeWords.test(x.name));
      if (t) return t.id;
    }
  }
  return null;
}

/** The plan for a set of files. */
export function planNotes(files: NoteFile[], world: Pick<World, 'types'>): NotePlan {
  const norm = files.map((f) => ({ ...f, path: f.path.replace(/\\/g, '/').replace(/^\/+/, '') })).filter((f) => !f.path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX'));
  // A zip of one folder: that folder is the vault.
  const tops = new Set(norm.map((f) => f.path.split('/')[0]));
  const strip = tops.size === 1 && norm.every((f) => f.path.includes('/')) ? `${[...tops][0]}/` : '';
  const list = norm.map((f) => ({ ...f, path: strip && f.path.startsWith(strip) ? f.path.slice(strip.length) : f.path }));
  const all = new Set(list.map((f) => f.path));
  const byFileName = new Map(list.map((f) => [(f.path.split('/').pop() ?? '').toLowerCase(), f.path]));
  const notion = list.some((f) => NOTION_ID.test(f.path.replace(/\.[a-z0-9]+$/i, '').split('/').pop() ?? ''));
  const obsidian = norm.some((f) => f.path.split('/').includes('.obsidian')) || list.some((f) => /\[\[/.test(f.text ?? ''));
  const md = list.filter((f) => /\.md$/i.test(f.path) && typeof f.text === 'string');
  const csv = list.filter((f) => /\.csv$/i.test(f.path) && typeof f.text === 'string');

  const notes: PlannedNote[] = md.map((f) => {
    let text = f.text!;
    const front = readFrontmatter(text);
    text = front.rest;
    const fields: [string, string][] = [];
    const aliases: string[] = [];
    let typeHint: string | undefined;
    for (const [k, v] of front.fields) {
      const key = k.toLowerCase();
      const val = Array.isArray(v) ? v : [v];
      if (key === 'aliases' || key === 'alias') aliases.push(...val.map(String));
      else if (key === 'type' || key === 'kind' || key === 'category') typeHint = val.join(', ');
      else if (!SKIP_FIELDS.has(key) && val.join(', ').trim()) fields.push([k, val.join(', ')]);
    }
    if (notion) {
      const props = readNotionProperties(text);
      fields.push(...props.fields);
      text = props.rest;
    }
    const name = noteName(f.path);
    // The note's own title as its first heading isn't repeated in its text.
    text = text.replace(/^\s*#\s+(.+)\r?\n/, (all2, h: string) => (clean(h).toLowerCase() === name.toLowerCase() ? '' : all2));
    const { body, pictures } = convertLinks(text.trim(), f.path, all, byFileName);
    return { path: f.path, name, folder: clean(f.path.split('/').length > 1 ? f.path.split('/')[0]! : ''), aliases: [...new Set(aliases.map((a) => a.trim()).filter((a) => a && a !== name))], fields, body, pictures, ...(typeHint ? { typeHint } : {}) };
  });

  // A note inside another's folder is part of it (Obsidian's folder notes; Notion's sub-pages).
  const byPath = new Map(notes.map((n) => [n.path, n]));
  for (const n of notes) {
    const dir = folderOf(n.path);
    if (!dir) continue;
    const parentDir = folderOf(dir);
    const candidates = [`${dir}.md`, `${dir}/${dir.split('/').pop()}.md`, ...(parentDir ? [`${parentDir}/${dir.split('/').pop()}.md`] : [])];
    const parent = candidates.map((c) => byPath.get(c)).find((p) => p && p.path !== n.path);
    if (parent && dir.split('/').length > 1) n.parentPath = parent.path;
    else if (parent && notion) n.parentPath = parent.path;
  }

  // Notion's databases: a row's columns are its fields; a row with no page becomes a note of its own.
  for (const c of csv) {
    const rows = readCsv(c.text!);
    const folder = clean(c.path.split('/').length > 1 ? c.path.split('/')[0]! : noteName(c.path));
    for (const row of rows) {
      const nameKey = Object.keys(row).find((k) => /^(name|title|navn|namn|titel)$/i.test(k)) ?? Object.keys(row)[0];
      const name = nameKey ? clean(row[nameKey] ?? '') : '';
      if (!name) continue;
      const fields = Object.entries(row).filter(([k, v]) => k !== nameKey && v.trim()) as [string, string][];
      const page = notes.find((n) => n.name.toLowerCase() === name.toLowerCase());
      if (page) {
        for (const [k, v] of fields) if (!page.fields.some(([pk]) => pk === k)) page.fields.push([k, v]);
      } else notes.push({ path: `${c.path}#${name}`, name, folder: folder || noteName(c.path), aliases: [], fields, body: '', pictures: [] });
    }
  }

  const counts = new Map<string, number>();
  for (const n of notes) counts.set(n.folder, (counts.get(n.folder) ?? 0) + 1);
  const folders = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([folder, count]) => ({ folder, count, typeId: typeForFolder(folder, world.types) }));
  const pictures = [...new Set(notes.flatMap((n) => n.pictures))];
  const ignored = list.filter((f) => !/\.(md|csv)$/i.test(f.path) && !pictures.includes(f.path)).length;
  return { source: notion ? 'notion' : obsidian ? 'obsidian' : 'markdown', notes, folders, pictures, ignored };
}

/** The type a note goes in: its own type field when the world has it, else its folder's choice. */
export function typeOfNote(note: PlannedNote, folderTypes: Record<string, string | null>, types: CardType[]): string | null {
  if (note.typeHint) {
    const hint = note.typeHint.toLowerCase();
    const t = types.find((x) => x.name.toLowerCase() === hint || x.plural.toLowerCase() === hint);
    if (t && folderTypes[note.folder] !== null) return t.id;
  }
  return folderTypes[note.folder] ?? null;
}
