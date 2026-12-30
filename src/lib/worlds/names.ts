import { COMMON_WORDS, type Card } from './model';

/**
 * Finding a world's names in what's written (pure): the names and other names (aliases) of every card, found as whole
 * words in any text, so a chapter or a card links to "Mira" without anyone typing a link.
 *
 * - The longest name wins ("Old Harrow" over "Harrow"); a capital in a name must be a capital in the text, so "Mira"
 *   isn't found in "mira" and "the Watch" is found in "The Watch" but not in "the watch".
 * - Plurals and possessives count: "Dragons", "Dragon's", "Dragons’".
 * - Common words never link on their own (COMMON_WORDS), and a name shorter than two letters never does.
 * - Two cards with the same name: the first one made wins (a name the author can change with an alias or a link).
 */

export interface NameEntry {
  cardId: string;
  /** The name as the card has it. */
  term: string;
}

export interface NameIndex {
  entries: NameEntry[];
  /** Lower-cased term → its entry. */
  byLower: Map<string, NameEntry>;
  /** One regular expression for all of them, or null when the world has no names to find. */
  pattern: RegExp | null;
}

export interface NameMatch {
  cardId: string;
  from: number;
  to: number;
  /** The words as written ("Dragon's"). */
  text: string;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = '[\\p{L}\\p{N}]';

function usable(term: string): boolean {
  const t = term.trim();
  if ([...t].length < 2) return false;
  return !COMMON_WORDS.has(t.toLowerCase());
}

export function buildNameIndex(cards: readonly Pick<Card, 'id' | 'name' | 'aliases' | 'createdAt' | 'archived'>[]): NameIndex {
  const byLower = new Map<string, NameEntry>();
  const ordered = [...cards].filter((c) => !c.archived).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const c of ordered) {
    for (const term of [c.name, ...(c.aliases ?? [])]) {
      const t = term.trim().replace(/\s+/g, ' ');
      if (!usable(t)) continue;
      const lower = t.toLowerCase();
      if (!byLower.has(lower)) byLower.set(lower, { cardId: c.id, term: t });
    }
  }
  const entries = [...byLower.values()];
  if (!entries.length) return { entries, byLower, pattern: null };
  // Longest first, so the alternation tries "Old Harrow" before "Harrow". Spaces in a name match any run of spaces.
  const alternation = [...entries]
    .sort((a, b) => b.term.length - a.term.length)
    .map((e) => escape(e.term).replace(/ /g, '\\s+'))
    .join('|');
  const pattern = new RegExp(`(?<!${WORD})(${alternation})(?:['’]s|s['’]|es|s)?(?!${WORD})`, 'giu');
  return { entries, byLower, pattern };
}

/** Capitals in the name are capitals in the text too. */
function capitalsAgree(term: string, written: string): boolean {
  const t = [...term.replace(/\s+/g, ' ')];
  const w = [...written.replace(/\s+/g, ' ')];
  if (t.length !== w.length) return false;
  for (let i = 0; i < t.length; i += 1) {
    const ch = t[i]!;
    if (ch !== ch.toLowerCase() && ch === ch.toUpperCase() && w[i] !== w[i]!.toUpperCase()) return false;
  }
  return true;
}

/** Every name found in a text, in order, never overlapping. */
export function findNames(text: string, index: NameIndex, skip?: { cardIds?: ReadonlySet<string>; terms?: ReadonlySet<string> }): NameMatch[] {
  if (!index.pattern || !text) return [];
  const out: NameMatch[] = [];
  index.pattern.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = index.pattern.exec(text))) {
    const base = m[1]!;
    const entry = index.byLower.get(base.replace(/\s+/g, ' ').toLowerCase());
    if (!entry || !capitalsAgree(entry.term, base)) continue;
    if (skip?.cardIds?.has(entry.cardId) || skip?.terms?.has(entry.term.toLowerCase())) continue;
    out.push({ cardId: entry.cardId, from: m.index, to: m.index + m[0].length, text: m[0] });
  }
  return out;
}

/** Which of the matches are each card's first in the text (the ones drawn underlined). */
export function firstMentions(matches: readonly { cardId: string }[], alreadyLinked: ReadonlySet<string> = new Set()): boolean[] {
  const seen = new Set(alreadyLinked);
  return matches.map((m) => {
    if (seen.has(m.cardId)) return false;
    seen.add(m.cardId);
    return true;
  });
}

// ---- Name spotting --------------------------------------------------------------------------------------------------

/** Capitalised words that are names nobody would make a card for. */
const NOT_NAMES = new Set(
  'i i’m i\'m i’ll i\'ll i’d i\'d monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december mr mrs ms dr sir lady lord god chapter prologue epilogue part book yes no oh ah okay ok'.split(' '),
);

const CAP_RUN = /\p{Lu}[\p{L}'’-]*(?:\s+(?:of\s+(?:the\s+)?)?\p{Lu}[\p{L}'’-]*)*/gu;

/**
 * Names in a world's writing that aren't cards yet ("not a card yet", with Make a card): words with a capital, not at
 * the start of a sentence, seen at least twice across the texts, that aren't a card's name or alias, a common word or
 * a word nobody makes a card for. Rules only, nothing is sent anywhere. Most-seen first.
 */
export function spotNames(texts: readonly string[], index: NameIndex, min = 2): { name: string; count: number }[] {
  const counts = new Map<string, { name: string; count: number }>();
  for (const text of texts) {
    CAP_RUN.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = CAP_RUN.exec(text))) {
      let name = m[0].replace(/['’]s$/, '').replace(/['’-]+$/, '').trim();
      const before = text.slice(0, m.index).replace(/[\s“"‘'(«—–-]+$/u, '');
      if (!before || /[.!?…:]$/.test(before) || /\n$/.test(text.slice(0, m.index))) {
        // A sentence's first word has its capital anyway: "Then Ilsa slept" still offers "Ilsa".
        const rest = name.split(/\s+/).slice(1).join(' ');
        if (!rest || /^of\b/.test(rest)) continue;
        name = rest;
      }
      if ([...name].length < 3) continue;
      const lower = name.toLowerCase();
      if (NOT_NAMES.has(lower) || COMMON_WORDS.has(lower) || NOT_NAMES.has(lower.split(' ')[0]!)) continue;
      if (index.byLower.has(lower) || findNames(name, index).length) continue;
      const hit = counts.get(lower) ?? { name, count: 0 };
      hit.count += 1;
      counts.set(lower, hit);
    }
  }
  return [...counts.values()].filter((c) => c.count >= min).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** A card's name and aliases suggested from its name ("Mira Vell" → "Mira"; "The Sword Coast" → "Sword Coast"). */
export function suggestedAliases(name: string, isPerson: boolean): string[] {
  const out: string[] = [];
  const bare = name.replace(/^(the|a|an)\s+/i, '');
  if (bare !== name && usable(bare)) out.push(bare);
  const words = bare.split(/\s+/);
  if (isPerson && words.length > 1 && usable(words[0]!)) out.push(words[0]!);
  return out;
}

// ---- Text out of a card's HTML --------------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** The plain text of a card's HTML (blocks become lines), without a browser. */
export function htmlToText(html: string): string {
  return html
    .replace(/<(br|\/p|\/h[1-6]|\/li|\/blockquote|\/div|\/tr)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#?\w+);/g, (all, e: string) => (e.startsWith('#') && e !== '#39' ? String.fromCodePoint(Number(e.slice(1).replace(/^x/, '0x'))) : (ENTITIES[e] ?? all)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** The cards a card's text links to by hand (`<span data-card="…">`), in order. */
export function linkedIds(html: string): string[] {
  const out: string[] = [];
  const re = /data-card="([A-Za-z0-9_.:-]{1,80})"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) out.push(m[1]!);
  return out;
}

/** The sentence around a place in a text, trimmed to about 200 characters. */
export function sentenceAround(text: string, at: number): string {
  const startCut = Math.max(text.lastIndexOf('\n', at - 1), ...['. ', '! ', '? ', '… '].map((s) => text.lastIndexOf(s, at - 1) + 1));
  const start = startCut > 0 ? startCut + 1 : 0;
  const ends = ['. ', '! ', '? ', '… ', '\n'].map((s) => text.indexOf(s, at)).filter((i) => i >= 0);
  const end = ends.length ? Math.min(...ends) + 1 : text.length;
  let s = text.slice(start, end).trim();
  if (s.length > 200) {
    const rel = at - start;
    const from = Math.max(0, rel - 90);
    s = `${from > 0 ? '…' : ''}${s.slice(from, from + 190).trim()}…`;
  }
  return s;
}
