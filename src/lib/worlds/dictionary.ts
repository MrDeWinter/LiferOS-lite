/**
 * A world's languages: each a dictionary of words with their meaning, how they're said and what kind of word
 * they are, written in the language's own script when it has one (a font of the author's, or letters mapped to other
 * signs). One world_items row of kind `language` each. Words of the world's languages are pointed out where they're
 * written (the card editor shows their meaning on hover). Pure.
 */

export const WORD_KINDS = ['noun', 'verb', 'adjective', 'adverb', 'name', 'phrase', 'other'] as const;
export type WordKind = (typeof WORD_KINDS)[number];

export interface WordEntry {
  id: string;
  word: string;
  meaning: string;
  pronunciation?: string;
  kind?: WordKind;
  notes?: string;
}

export interface LanguageScript {
  /** A font file of the world (a .ttf, .otf or .woff the author uploaded) the language is written in. */
  fontFileId?: string;
  fontName?: string;
  /** Letters (or groups of letters) written as other signs: { "th": "ᚦ", "a": "ᚨ" }. */
  letters?: Record<string, string>;
}

export interface Language {
  id: string;
  worldId: string;
  kind: 'language';
  name: string;
  about?: string;
  script?: LanguageScript;
  words: WordEntry[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
  by?: string;
}

export const LANGUAGE_LIMITS = { name: 80, about: 2000, words: 3000, word: 80, meaning: 600, notes: 1200, letters: 120 } as const;

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/\u0000/g, '').trim().slice(0, max) : '');
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_.:-]{1,80}$/.test(v);
const iso = (v: unknown, fallback: string) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : fallback);

export function cleanWord(raw: unknown): WordEntry | null {
  const r = raw as Record<string, unknown>;
  if (!r || typeof r !== 'object' || !isId(r.id)) return null;
  const word = str(r.word, LANGUAGE_LIMITS.word);
  if (!word) return null;
  return {
    id: r.id,
    word,
    meaning: str(r.meaning, LANGUAGE_LIMITS.meaning),
    ...(str(r.pronunciation, 120) ? { pronunciation: str(r.pronunciation, 120) } : {}),
    ...(WORD_KINDS.includes(r.kind as WordKind) ? { kind: r.kind as WordKind } : {}),
    ...(str(r.notes, LANGUAGE_LIMITS.notes) ? { notes: str(r.notes, LANGUAGE_LIMITS.notes) } : {}),
  };
}

export function cleanLanguage(raw: unknown): Language | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name, LANGUAGE_LIMITS.name);
  if (!isId(r.id) || !isId(r.worldId) || !name) return null;
  const now = new Date().toISOString();
  const s = (r.script && typeof r.script === 'object' ? r.script : {}) as Record<string, unknown>;
  const letters: Record<string, string> = {};
  for (const [k, v] of Object.entries(s.letters && typeof s.letters === 'object' ? (s.letters as Record<string, unknown>) : {}).slice(0, LANGUAGE_LIMITS.letters)) {
    const key = str(k, 6).toLowerCase();
    const sign = str(v, 8);
    if (key && sign) letters[key] = sign;
  }
  const script: LanguageScript = {
    ...(isId(s.fontFileId) ? { fontFileId: s.fontFileId } : {}),
    ...(str(s.fontName, 80) ? { fontName: str(s.fontName, 80) } : {}),
    ...(Object.keys(letters).length ? { letters } : {}),
  };
  const words: WordEntry[] = [];
  const seen = new Set<string>();
  for (const w of Array.isArray(r.words) ? r.words : []) {
    const clean = cleanWord(w);
    if (clean && !seen.has(clean.id)) {
      seen.add(clean.id);
      words.push(clean);
    }
  }
  return {
    id: r.id,
    worldId: r.worldId,
    kind: 'language',
    name,
    ...(str(r.about, LANGUAGE_LIMITS.about) ? { about: str(r.about, LANGUAGE_LIMITS.about) } : {}),
    ...(Object.keys(script).length ? { script } : {}),
    words: words.slice(0, LANGUAGE_LIMITS.words),
    createdAt: iso(r.createdAt, now),
    createdBy: str(r.createdBy, 80),
    updatedAt: iso(r.updatedAt, now),
    updatedBy: str(r.updatedBy, 80),
    ...(str(r.by, 80) ? { by: str(r.by, 80) } : {}),
  };
}

export function newLanguage(input: { id: string; worldId: string; name: string; by: string; at: string }): Language {
  return { id: input.id, worldId: input.worldId, kind: 'language', name: input.name, words: [], createdAt: input.at, createdBy: input.by, updatedAt: input.at, updatedBy: input.by };
}

/** A word written in the language's letters (longest groups first: "th" before "t"); unchanged without letters. */
export function inLetters(script: LanguageScript | undefined, text: string): string {
  const letters = script?.letters;
  if (!letters || !Object.keys(letters).length) return text;
  const keys = Object.keys(letters).sort((a, b) => b.length - a.length);
  let out = '';
  for (let i = 0; i < text.length; ) {
    const lower = text.slice(i).toLowerCase();
    const k = keys.find((key) => lower.startsWith(key));
    if (k) {
      out += letters[k];
      i += k.length;
    } else {
      out += text[i];
      i += 1;
    }
  }
  return out;
}

/** The words of a world's languages, for pointing them out where they're written. */
export interface WordIndex {
  byLower: Map<string, { language: Language; entry: WordEntry }[]>;
  pattern: RegExp | null;
}

const WORD = '[\\p{L}\\p{N}]';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function buildWordIndex(languages: readonly Language[]): WordIndex {
  const byLower = new Map<string, { language: Language; entry: WordEntry }[]>();
  for (const language of languages) {
    for (const entry of language.words) {
      const lower = entry.word.toLowerCase();
      if ([...lower].length < 2) continue;
      byLower.set(lower, [...(byLower.get(lower) ?? []), { language, entry }]);
    }
  }
  if (!byLower.size) return { byLower, pattern: null };
  const alternation = [...byLower.keys()].sort((a, b) => b.length - a.length).map((w) => escape(w).replace(/ /g, '\\s+')).join('|');
  return { byLower, pattern: new RegExp(`(?<!${WORD})(${alternation})(?!${WORD})`, 'giu') };
}

/** Every word of the world's languages in a text, in order. */
export function findWords(text: string, index: WordIndex): { from: number; to: number; lower: string }[] {
  if (!index.pattern || !text) return [];
  const out: { from: number; to: number; lower: string }[] = [];
  index.pattern.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = index.pattern.exec(text))) out.push({ from: m.index, to: m.index + m[0].length, lower: m[0].replace(/\s+/g, ' ').toLowerCase() });
  return out;
}

/** Words that match a search, in the word, its meaning or its notes, the word itself first. */
export function searchWords(language: Language, query: string): WordEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...language.words].sort((a, b) => a.word.localeCompare(b.word));
  const score = (w: WordEntry) => (w.word.toLowerCase() === q ? 4 : w.word.toLowerCase().startsWith(q) ? 3 : w.meaning.toLowerCase().includes(q) ? 2 : (w.notes ?? '').toLowerCase().includes(q) || w.word.toLowerCase().includes(q) ? 1 : 0);
  return language.words.map((w) => ({ w, s: score(w) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.w.word.localeCompare(b.w.word)).map((x) => x.w);
}

export const KIND_NAMES: Record<WordKind, string> = { noun: 'Noun', verb: 'Verb', adjective: 'Adjective', adverb: 'Adverb', name: 'Name', phrase: 'Phrase', other: 'Other' };
