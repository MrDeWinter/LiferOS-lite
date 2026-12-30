/**
 * Writing in a world: stories on a shelf, each with its chapters in order; a
 * chapter has drafts (each with its own short history), the one being written and the one readers see, notes (on a
 * passage or general), a label in place of its number ("Prologue"), a date on the world's calendar (a story beat on
 * a timeline) and a sound to write to. Pure.
 *
 * A story is one world_items row (kind `story`); each chapter is its own row (kind `chapter`), so two people writing
 * different chapters never touch the same row, and a chapter's drafts and history stay within a row's size.
 */

import type { DateParts } from './calendar';
import { cleanParts } from './timelines';
import { htmlToText } from './names';

export interface WritingNote {
  id: string;
  text: string;
  /** The passage it's about, as it read when the note was made. */
  quote?: string;
  createdAt: string;
  /** Who wrote it (a person's id), and their name or an agent's as shown. */
  by: string;
  byName?: string;
  done?: boolean;
}

export interface DraftSnapshot {
  at: string;
  html: string;
  words: number;
}

export interface ChapterDraft {
  id: string;
  name: string;
  html: string;
  words: number;
  updatedAt: string;
  /** Earlier states of this draft, newest first, kept as it changes (at most one every 10 minutes, 8 in all). */
  history: DraftSnapshot[];
}

export interface ChapterSound {
  /** A file of the world (store's world files). */
  fileId: string;
  name: string;
  type: string;
  loop: boolean;
  /** 0 to 1. */
  volume: number;
}

export interface Chapter {
  id: string;
  worldId: string;
  kind: 'chapter';
  storyId: string;
  title: string;
  /** Shown in place of its number ("Prologue", "Interlude"); a labelled chapter is outside the count. */
  label?: string;
  drafts: ChapterDraft[];
  /** The draft being written, and the one readers see. */
  draftId: string;
  readerDraftId: string;
  notes: WritingNote[];
  /** When it happens, on the world's calendar (a beat on the story's timeline). */
  when?: DateParts;
  sound?: ChapterSound;
  /** Names kept plain in this chapter ("Don't link here"). */
  unlinked?: string[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export interface Story {
  id: string;
  worldId: string;
  kind: 'story';
  name: string;
  blurb?: string;
  /** A 2:3 cover, a small data URL. */
  cover?: string;
  /** The story's typeface: a Fontshare font's slug, or 'book' / 'clean' / 'typewriter'. */
  font?: string;
  /** Its chapters, in order (ids). */
  chapterIds: string[];
  /** The timeline its dated chapters show on, as the story's own lane. */
  timelineId?: string;
  /** Notes about the whole story. */
  notes: WritingNote[];
  /** How it's made into a book: pages, type, front matter. */
  book?: BookSettings;
  /** Its cover as a book: one jacket across the back, spine and front. */
  jacket?: BookJacket;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const WRITING_LIMITS = {
  name: 160,
  blurb: 1200,
  label: 40,
  note: 4000,
  quote: 600,
  notes: 200,
  drafts: 10,
  history: 8,
  cover: 140_000,
  /** What a chapter row may take (the database allows 512 KB); its history gives way first. */
  chapterBytes: 440_000,
} as const;

export const BUILTIN_FONTS: Record<string, { name: string; stack: string }> = {
  book: { name: 'Book', stack: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif" },
  clean: { name: 'Clean', stack: "'Avenir Next', 'Segoe UI', system-ui, sans-serif" },
  typewriter: { name: 'Typewriter', stack: "'Courier Prime', 'Courier New', monospace" },
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);
const html = (v: unknown) => (typeof v === 'string' ? v.replace(/\u0000/g, '') : '');
const bytes = (s: string) => s.length * 2;

// ---- Counting words ---------------------------------------------------------------------------------------------------

/**
 * Words as a word processor counts them: runs of letters or digits separated by spaces, dashes between words (an em or
 * en dash, "—"), or slashes; a hyphen or an apostrophe inside a word keeps it one ("well-known", "don't"); punctuation
 * alone isn't a word.
 */
export function countWords(text: string): number {
  return text.split(/[\s—–/]+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
export const wordsIn = (h: string) => countWords(htmlToText(h));

// ---- Cleaning -----------------------------------------------------------------------------------------------------------

export function cleanNote(raw: unknown): WritingNote | null {
  const r = raw as Record<string, unknown>;
  const text = str(r?.text, WRITING_LIMITS.note);
  if (!isId(r?.id) || !text) return null;
  const now = new Date().toISOString();
  return {
    id: r.id,
    text,
    ...(str(r.quote, WRITING_LIMITS.quote) ? { quote: str(r.quote, WRITING_LIMITS.quote) } : {}),
    createdAt: iso(r.createdAt, now),
    by: str(r.by, 80),
    ...(str(r.byName, 80) ? { byName: str(r.byName, 80) } : {}),
    ...(r.done === true ? { done: true } : {}),
  };
}
const cleanNotes = (v: unknown) => (Array.isArray(v) ? v : []).map(cleanNote).filter((n): n is WritingNote => n !== null).slice(-WRITING_LIMITS.notes);

function cleanDraft(raw: unknown): ChapterDraft | null {
  const r = raw as Record<string, unknown>;
  if (!isId(r?.id)) return null;
  const text = html(r.html);
  const now = new Date().toISOString();
  const history: DraftSnapshot[] = [];
  for (const h of Array.isArray(r.history) ? r.history : []) {
    const hh = h as Record<string, unknown>;
    if (typeof hh?.html !== 'string') continue;
    history.push({ at: iso(hh.at, now), html: html(hh.html), words: typeof hh.words === 'number' ? hh.words : wordsIn(html(hh.html)) });
  }
  return { id: r.id, name: str(r.name, 60) || 'Draft', html: text, words: wordsIn(text), updatedAt: iso(r.updatedAt, now), history: history.slice(0, WRITING_LIMITS.history) };
}

export function cleanChapter(raw: unknown): Chapter | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isId(r.id) || !isId(r.worldId) || !isId(r.storyId)) return null;
  const now = new Date().toISOString();
  const drafts: ChapterDraft[] = [];
  for (const d of Array.isArray(r.drafts) ? r.drafts : []) {
    const clean = cleanDraft(d);
    if (clean && !drafts.some((x) => x.id === clean.id)) drafts.push(clean);
  }
  if (!drafts.length) drafts.push({ id: 'draft-1', name: 'Draft 1', html: '', words: 0, updatedAt: now, history: [] });
  const ids = new Set(drafts.map((d) => d.id));
  const draftId = isId(r.draftId) && ids.has(r.draftId) ? r.draftId : drafts[0]!.id;
  const readerDraftId = isId(r.readerDraftId) && ids.has(r.readerDraftId) ? r.readerDraftId : draftId;
  const when = cleanParts(r.when);
  const s = r.sound && typeof r.sound === 'object' ? (r.sound as Record<string, unknown>) : null;
  const unlinked = [...new Set((Array.isArray(r.unlinked) ? r.unlinked : []).map((a) => str(a, 80)).filter(Boolean))].slice(0, 60);
  const chapter: Chapter = {
    id: r.id,
    worldId: r.worldId,
    kind: 'chapter',
    storyId: r.storyId,
    title: str(r.title, WRITING_LIMITS.name) || 'Untitled',
    ...(str(r.label, WRITING_LIMITS.label) ? { label: str(r.label, WRITING_LIMITS.label) } : {}),
    drafts: drafts.slice(0, WRITING_LIMITS.drafts),
    draftId,
    readerDraftId,
    notes: cleanNotes(r.notes),
    ...(when ? { when } : {}),
    ...(s && isId(s.fileId) ? { sound: { fileId: s.fileId, name: str(s.name, 120) || 'Sound', type: str(s.type, 60) || 'audio/mpeg', loop: s.loop !== false, volume: typeof s.volume === 'number' ? Math.max(0, Math.min(1, s.volume)) : 0.5 } } : {}),
    ...(unlinked.length ? { unlinked } : {}),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
  return withinSize(chapter);
}

/** A chapter kept within a row's size: the oldest history gives way first, then other drafts' history. */
export function withinSize(c: Chapter): Chapter {
  let out = c;
  const size = () => bytes(JSON.stringify(out));
  while (size() > WRITING_LIMITS.chapterBytes) {
    const withHistory = [...out.drafts].sort((a, b) => Number(a.id === out.draftId) - Number(b.id === out.draftId) || b.history.length - a.history.length).find((d) => d.history.length);
    if (!withHistory) break;
    out = { ...out, drafts: out.drafts.map((d) => (d.id === withHistory.id ? { ...d, history: d.history.slice(0, -1) } : d)) };
  }
  return out;
}

export function cleanStory(raw: unknown): Story | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, WRITING_LIMITS.name);
  if (!isId(r.id) || !isId(r.worldId) || !name) return null;
  const now = new Date().toISOString();
  const cover = typeof r.cover === 'string' && /^data:image\/(webp|jpeg|png);base64,/.test(r.cover) && r.cover.length <= WRITING_LIMITS.cover ? r.cover : undefined;
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'story',
    name,
    ...(str(r.blurb, WRITING_LIMITS.blurb) ? { blurb: str(r.blurb, WRITING_LIMITS.blurb) } : {}),
    ...(cover ? { cover } : {}),
    ...(typeof r.font === 'string' && /^[a-z0-9-]{1,60}$/.test(r.font) ? { font: r.font } : {}),
    chapterIds: [...new Set((Array.isArray(r.chapterIds) ? r.chapterIds : []).filter(isId))].slice(0, 1000),
    ...(isId(r.timelineId) ? { timelineId: r.timelineId } : {}),
    notes: cleanNotes(r.notes),
    ...(r.book && typeof r.book === 'object' ? { book: cleanBook(r.book) } : {}),
    ...(r.jacket && typeof r.jacket === 'object' ? { jacket: cleanJacket(r.jacket) } : {}),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

// ---- The book -------------------------------------------------------------------------------------------------

export const TRIMS = {
  pocket: { name: 'Pocket (4.25 × 6.87 in)', w: 4.25, h: 6.87 },
  trade: { name: 'Trade (5.5 × 8.5 in)', w: 5.5, h: 8.5 },
  royal: { name: 'Royal (6 × 9 in)', w: 6, h: 9 },
  a5: { name: 'A5 (148 × 210 mm)', w: 5.83, h: 8.27 },
  'manuscript-a4': { name: 'Manuscript, A4', w: 8.27, h: 11.69 },
  'manuscript-letter': { name: 'Manuscript, US Letter', w: 8.5, h: 11 },
} as const;
export type Trim = keyof typeof TRIMS;

export const SCENE_BREAKS = { stars: '* * *', asterism: '⁂', fleuron: '❧', dash: '—', line: '', space: '' } as const;
export type SceneBreak = keyof typeof SCENE_BREAKS;

/** The ways a passage can be set apart in a book (a letter, a text message, an email), kept on its paragraphs. */
export const BOOK_STYLES = ['letter', 'message', 'email', 'centred', 'verse'] as const;
export type BookStyle = (typeof BOOK_STYLES)[number];
export const BOOK_STYLE_NAMES: Record<BookStyle, string> = { letter: 'A letter', message: 'A text message', email: 'An email', centred: 'Centred', verse: 'Verse' };

export interface BookSettings {
  trim: Trim;
  margins: 'narrow' | 'normal' | 'wide';
  /** In points. */
  fontSize: number;
  lineHeight: number;
  paragraphs: 'indented' | 'spaced';
  dropCaps: boolean;
  /** The first words of a chapter in small capitals. */
  smallCaps: boolean;
  sceneBreak: SceneBreak;
  titlePage: boolean;
  author: string;
  subtitle?: string;
  dedication?: string;
  /** The copyright page's words. */
  rights?: string;
  contents: boolean;
  runningHeads: boolean;
  pageNumbers: boolean;
  /** Chapters start on a right-hand page. */
  chaptersOnRight: boolean;
  /** Which draft of each chapter goes in. */
  draft: 'readers' | 'writing';
}

export const DEFAULT_BOOK: BookSettings = {
  trim: 'trade',
  margins: 'normal',
  fontSize: 11,
  lineHeight: 1.45,
  paragraphs: 'indented',
  dropCaps: true,
  smallCaps: true,
  sceneBreak: 'stars',
  titlePage: true,
  author: '',
  contents: true,
  runningHeads: true,
  pageNumbers: true,
  chaptersOnRight: false,
  draft: 'readers',
};

export function cleanBook(raw: unknown): BookSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  const d = DEFAULT_BOOK;
  return {
    trim: pick(r.trim, Object.keys(TRIMS) as Trim[], d.trim),
    margins: pick(r.margins, ['narrow', 'normal', 'wide'] as const, d.margins),
    fontSize: Math.round(num(r.fontSize, 8, 16, d.fontSize) * 2) / 2,
    lineHeight: Math.round(num(r.lineHeight, 1.1, 2, d.lineHeight) * 100) / 100,
    paragraphs: pick(r.paragraphs, ['indented', 'spaced'] as const, d.paragraphs),
    dropCaps: bool(r.dropCaps, d.dropCaps),
    smallCaps: bool(r.smallCaps, d.smallCaps),
    sceneBreak: pick(r.sceneBreak, Object.keys(SCENE_BREAKS) as SceneBreak[], d.sceneBreak),
    titlePage: bool(r.titlePage, d.titlePage),
    author: str(r.author, 120),
    ...(str(r.subtitle, 200) ? { subtitle: str(r.subtitle, 200) } : {}),
    ...(str(r.dedication, 600) ? { dedication: str(r.dedication, 600) } : {}),
    ...(str(r.rights, 1200) ? { rights: str(r.rights, 1200) } : {}),
    contents: bool(r.contents, d.contents),
    runningHeads: bool(r.runningHeads, d.runningHeads),
    pageNumbers: bool(r.pageNumbers, d.pageNumbers),
    chaptersOnRight: bool(r.chaptersOnRight, d.chaptersOnRight),
    draft: pick(r.draft, ['readers', 'writing'] as const, d.draft),
  };
}

export const JACKET_KINDS = ['hardcover', 'paperback', 'paper'] as const;
export type JacketKind = (typeof JACKET_KINDS)[number];
export const JACKET_TEXTURES = ['none', 'linen', 'cloth', 'leather', 'paper'] as const;
export type JacketTexture = (typeof JACKET_TEXTURES)[number];

export interface BookJacket {
  kind: JacketKind;
  /** The wrap picture across back, spine and front (a world file), with its size. */
  picture?: { fileId: string; width: number; height: number; type: string };
  /** How the picture sits: zoom 1 to 3, and its middle moved (−1 to 1 across and down). */
  zoom: number;
  x: number;
  y: number;
  /** The jacket's colour where there's no picture (or under a texture). */
  color: string;
  texture: JacketTexture;
  /** The title and author set on the front and spine. */
  lettering: boolean;
}

export const DEFAULT_JACKET: BookJacket = { kind: 'paperback', zoom: 1, x: 0, y: 0, color: '#2E3B4E', texture: 'none', lettering: true };

export function cleanJacket(raw: unknown): BookJacket {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const p = r.picture && typeof r.picture === 'object' ? (r.picture as Record<string, unknown>) : null;
  const num = (v: unknown, lo: number, hi: number, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback);
  return {
    kind: JACKET_KINDS.includes(r.kind as JacketKind) ? (r.kind as JacketKind) : DEFAULT_JACKET.kind,
    ...(p && isId(p.fileId) && typeof p.width === 'number' && typeof p.height === 'number' ? { picture: { fileId: p.fileId, width: Math.round(p.width), height: Math.round(p.height), type: str(p.type, 40) || 'image/webp' } } : {}),
    zoom: Math.round(num(r.zoom, 1, 3, 1) * 100) / 100,
    x: Math.round(num(r.x, -1, 1, 0) * 100) / 100,
    y: Math.round(num(r.y, -1, 1, 0) * 100) / 100,
    color: typeof r.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(r.color) ? r.color.toUpperCase() : DEFAULT_JACKET.color,
    texture: JACKET_TEXTURES.includes(r.texture as JacketTexture) ? (r.texture as JacketTexture) : 'none',
    lettering: r.lettering !== false,
  };
}

/** About how many printed pages a story makes (for the spine's width): words per page by trim and type size. */
export function pagesFor(words: number, book: BookSettings): number {
  const t = TRIMS[book.trim];
  const perPage = Math.round(((t.w - 1.4) * (t.h - 1.6) * 15 * 11 * 11) / (book.fontSize * book.fontSize * book.lineHeight));
  return Math.max(8, Math.ceil(words / Math.max(80, perPage)) + 4);
}

/** The jacket's parts in inches: back and front panels, the spine (paper about 0.0025 in a page), and a hardcover's wraps. */
export function jacketLayout(book: BookSettings, jacket: BookJacket, pages: number): { front: number; spine: number; height: number; wrap: number; total: number } {
  const t = TRIMS[book.trim];
  const board = jacket.kind === 'hardcover' ? 0.125 : 0;
  const spine = Math.max(0.12, pages * 0.0025 + board * 2);
  const wrap = jacket.kind === 'hardcover' ? 0.75 : jacket.kind === 'paperback' ? 0.125 : 0;
  const front = t.w + board;
  const height = t.h + board * 2 + wrap * 2;
  return { front, spine, height, wrap, total: wrap * 2 + front * 2 + spine };
}

/** The picture a jacket wants, at 300 dots an inch, in pixels. */
export function jacketPixels(book: BookSettings, jacket: BookJacket, pages: number): { width: number; height: number } {
  const l = jacketLayout(book, jacket, pages);
  return { width: Math.round(l.total * 300), height: Math.round(l.height * 300) };
}

/** A paragraph that only says "scene break" (* * *, #, ~, ⁂, a lone dash or bullet). */
export const isSceneBreakText = (text: string) => /^[\s*#~•·⁂❧\-–—=_]{1,12}$/.test(text) && /[*#~•·⁂❧\-–—=_]/.test(text);

// ---- Making and changing ------------------------------------------------------------------------------------------------

export function newStory(input: { id: string; worldId: string; name: string; by: string; at: string }): Story {
  return { id: input.id, worldId: input.worldId, kind: 'story', name: input.name, chapterIds: [], notes: [], createdAt: input.at, createdBy: input.by, updatedAt: input.at, updatedBy: input.by };
}

export function newChapter(input: { id: string; worldId: string; storyId: string; title: string; html?: string; by: string; at: string; label?: string }): Chapter {
  const text = input.html ?? '';
  return {
    id: input.id,
    worldId: input.worldId,
    kind: 'chapter',
    storyId: input.storyId,
    title: input.title,
    ...(input.label ? { label: input.label } : {}),
    drafts: [{ id: 'draft-1', name: 'Draft 1', html: text, words: wordsIn(text), updatedAt: input.at, history: [] }],
    draftId: 'draft-1',
    readerDraftId: 'draft-1',
    notes: [],
    createdAt: input.at,
    createdBy: input.by,
    updatedAt: input.at,
    updatedBy: input.by,
  };
}

export const draftOf = (c: Chapter, id?: string | null) => c.drafts.find((d) => d.id === (id ?? c.draftId)) ?? c.drafts[0]!;

/** How long a draft's state must stand before it's kept in its history again. */
export const HISTORY_EVERY_MS = 10 * 60_000;

/**
 * New text for a draft. Its state before goes into its history when the last kept one is older than ten minutes (so
 * an afternoon's writing leaves a few states to go back to, not one per keystroke).
 */
export function writeDraft(c: Chapter, draftId: string, text: string, at: string): Chapter {
  return {
    ...c,
    drafts: c.drafts.map((d) => {
      if (d.id !== draftId || d.html === text) return d;
      const last = d.history[0];
      const keep = d.html.trim() && (!last || Date.parse(at) - Date.parse(last.at) >= HISTORY_EVERY_MS) && d.html !== last?.html;
      const history = keep ? [{ at: d.updatedAt, html: d.html, words: d.words }, ...d.history].slice(0, WRITING_LIMITS.history) : d.history;
      return { ...d, html: text, words: wordsIn(text), updatedAt: at, history };
    }),
  };
}

/** A new draft: a copy of one (to rework it), or empty. Becomes the one being written. */
export function addDraft(c: Chapter, input: { id: string; name: string; from?: string; at: string; html?: string }): Chapter {
  if (c.drafts.length >= WRITING_LIMITS.drafts) throw new Error(`A chapter keeps ${WRITING_LIMITS.drafts} drafts at most.`);
  const from = input.from ? draftOf(c, input.from) : null;
  const text = input.html ?? from?.html ?? '';
  return { ...c, drafts: [...c.drafts, { id: input.id, name: input.name.trim().slice(0, 60) || `Draft ${c.drafts.length + 1}`, html: text, words: wordsIn(text), updatedAt: input.at, history: [] }], draftId: input.id };
}

export function removeDraft(c: Chapter, draftId: string): Chapter {
  if (c.drafts.length < 2) throw new Error('A chapter keeps at least one draft.');
  const drafts = c.drafts.filter((d) => d.id !== draftId);
  return { ...c, drafts, draftId: c.draftId === draftId ? drafts[0]!.id : c.draftId, readerDraftId: c.readerDraftId === draftId ? (c.draftId === draftId ? drafts[0]!.id : c.draftId) : c.readerDraftId };
}

/** A state from a draft's history put back into it (what it says now goes into the history first). */
export function restoreDraft(c: Chapter, draftId: string, at: string, when: string): Chapter {
  const d = draftOf(c, draftId);
  const snap = d.history.find((h) => h.at === at);
  if (!snap) throw new Error('That earlier state isn’t kept any more.');
  return {
    ...c,
    drafts: c.drafts.map((x) => (x.id !== draftId ? x : { ...x, html: snap.html, words: snap.words, updatedAt: when, history: [{ at: x.updatedAt, html: x.html, words: x.words }, ...x.history.filter((h) => h.at !== at)].slice(0, WRITING_LIMITS.history) })),
  };
}

// ---- Reading a story ----------------------------------------------------------------------------------------------------

/** A story's chapters in its order (ones it doesn't list yet go last, oldest first). */
export function chaptersOf(story: Story, all: Chapter[]): Chapter[] {
  const mine = all.filter((c) => c.storyId === story.id);
  const at = new Map(story.chapterIds.map((id, i) => [id, i]));
  return [...mine].sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9) || a.createdAt.localeCompare(b.createdAt));
}

/** What each chapter is called in the list: its label, or "Chapter n" counting only chapters without one. */
export function chapterHeads(chapters: Chapter[]): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const c of chapters) out.set(c.id, c.label || `Chapter ${(n += 1)}`);
  return out;
}

export const storyWords = (chapters: Chapter[]) => chapters.reduce((s, c) => s + draftOf(c).words, 0);

/** Reading time at about 250 words a minute, in words. */
export function readingTime(words: number): string {
  const m = Math.round(words / 250);
  if (m < 1) return 'under a minute';
  if (m < 60) return `${m} ${m === 1 ? 'minute' : 'minutes'}`;
  const h = Math.round(m / 6) / 10;
  return `${h} ${h === 1 ? 'hour' : 'hours'}`;
}

/** Cards a chapter names, in the order they first appear (its links made by hand count from where they are). */
export function cardsInOrder(found: { cardId: string; from: number }[], linked: { cardId: string; at: number }[]): string[] {
  const firsts = new Map<string, number>();
  for (const f of found) if (!firsts.has(f.cardId) || firsts.get(f.cardId)! > f.from) firsts.set(f.cardId, f.from);
  for (const l of linked) if (!firsts.has(l.cardId) || firsts.get(l.cardId)! > l.at) firsts.set(l.cardId, l.at);
  return [...firsts.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

// ---- Bringing in a manuscript -------------------------------------------------------------------------------------------

const CHAPTER_LINE = /^(chapter|ch\.|part|book|prologue|epilogue|interlude|foreword|afterword|preface|kapitel|kapitel|chapitre|capítulo|hoofdstuk)\b|^[ivxlcdm]+\.?$|^\d{1,3}\.?$/i;
const NAMED_LABELS = /^(prologue|epilogue|interlude|foreword|afterword|preface)\b/i;

export interface ManuscriptChapter {
  title: string;
  label?: string;
  html: string;
}

/**
 * A manuscript's HTML (from a Word file, or text made into paragraphs) cut into chapters: at its biggest headings
 * (the level that appears more than once), or else at lines that read like chapter starts ("Chapter 3", "Prologue",
 * "IV"). What comes before the first is its own chapter only if it has words. A heading becomes the chapter's title;
 * "Prologue" and the like become its label.
 */
export function splitManuscript(source: string): ManuscriptChapter[] {
  const doc = new DOMParser().parseFromString(`<body>${source}</body>`, 'text/html');
  const blocks = [...doc.body.children];
  const level = ['H1', 'H2', 'H3'].find((h) => blocks.filter((b) => b.tagName === h).length >= 2) ?? ['H1', 'H2', 'H3'].find((h) => blocks.some((b) => b.tagName === h));
  const isStart = (b: Element) => (level ? b.tagName === level : b.tagName === 'P' && (b.textContent ?? '').trim().length <= 60 && CHAPTER_LINE.test((b.textContent ?? '').trim()));
  const out: ManuscriptChapter[] = [];
  let current: { title: string; parts: string[] } | null = null;
  const close = () => {
    if (!current) return;
    const body = current.parts.join('');
    const title = current.title;
    if (title || countWords(htmlToText(body)) > 0) {
      const named = NAMED_LABELS.exec(title);
      const numbered = /^(chapter|ch\.|kapitel|chapitre|capítulo|hoofdstuk)\s+([\divxlcdm]+|[a-z]+)\s*[:.\-–—]?\s*(.*)$/i.exec(title);
      out.push({
        title: numbered ? numbered[3]!.trim() || title : named ? title.slice(named[0].length).replace(/^[\s:.\-–—]+/, '') || named[0] : title || 'Opening',
        ...(named ? { label: named[0][0]!.toUpperCase() + named[0].slice(1).toLowerCase() } : {}),
        html: body,
      });
    }
  };
  for (const b of blocks) {
    if (isStart(b)) {
      close();
      current = { title: (b.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, WRITING_LIMITS.name), parts: [] };
    } else {
      current ??= { title: '', parts: [] };
      current.parts.push(b.outerHTML);
    }
  }
  close();
  return out;
}

/** Plain text (or Markdown) as paragraphs, with "# Heading" lines as headings. */
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}|\n(?=#)/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const h = /^(#{1,3})\s+(.*)$/.exec(p);
      return h ? `<h${h[1]!.length}>${esc(h[2]!)}</h${h[1]!.length}>` : `<p>${esc(p).replace(/\n/g, '<br>')}</p>`;
    })
    .join('');
}
