/**
 * Emoji for writing (components/emoji/EmojiPicker.tsx): Unicode's emoji with
 * their English names and search words from emojibase-data (MIT), loaded the
 * first time a picker opens. Emoji this computer can't draw yet (newer than
 * its emoji font) are left out. The ones used recently and the skin tone are
 * kept in this browser.
 */

export interface PickerEmoji {
  emoji: string;
  label: string;
  /** Words it's found by. */
  tags: string[];
  /** The same emoji in skin tones 1–5 (light to dark), when it has them. */
  skins?: string[];
}

export interface EmojiGroup {
  key: string;
  label: string;
  /** The emoji its tab shows. */
  icon: string;
  emoji: PickerEmoji[];
}

export interface EmojiSet {
  groups: EmojiGroup[];
  /** Every emoji (and skin tone) by itself, for recently used ones. */
  byChar: Map<string, PickerEmoji>;
}

/** emojibase-data's en/data.json, the parts used here. */
interface RawEmoji {
  emoji: string;
  label: string;
  hexcode: string;
  version: number;
  group?: number;
  order?: number;
  tags?: string[];
  skins?: { emoji: string; tone?: number | number[] }[];
}

/** Unicode's groups, without "components" (skin tones and hair styles on their own). */
const GROUPS = [
  { group: 0, key: 'smileys', label: 'Smileys & emotion', icon: '😀' },
  { group: 1, key: 'people', label: 'People & body', icon: '👋' },
  { group: 3, key: 'nature', label: 'Animals & nature', icon: '🐻' },
  { group: 4, key: 'food', label: 'Food & drink', icon: '🍔' },
  { group: 5, key: 'travel', label: 'Travel & places', icon: '🚗' },
  { group: 6, key: 'activities', label: 'Activities', icon: '⚽' },
  { group: 7, key: 'objects', label: 'Objects', icon: '💡' },
  { group: 8, key: 'symbols', label: 'Symbols', icon: '❤️' },
  { group: 9, key: 'flags', label: 'Flags', icon: '🏳️' },
];

/** Whether this computer draws an emoji in colour (its emoji font has it), rather than as a box. */
function drawsInColour(emoji: string): boolean {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return true;
  ctx.font = '24px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#000';
  ctx.fillText(emoji, 2, 2);
  const { data } = ctx.getImageData(0, 0, 32, 32);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! > 0 && (data[i] !== data[i + 1] || data[i + 1] !== data[i + 2])) return true;
  }
  return false;
}

/** The newest emoji version this computer draws: tried from the newest down, with a few single emoji of each. */
function newestDrawn(raw: RawEmoji[]): number {
  const samples = new Map<number, string[]>();
  for (const e of raw) {
    if (e.hexcode.includes('-') || e.group === undefined || e.group === 2) continue;
    const list = samples.get(e.version) ?? [];
    if (list.length < 3) samples.set(e.version, [...list, e.emoji]);
  }
  for (const version of [...samples.keys()].sort((a, b) => b - a)) {
    // Every emoji font since 2018 has these.
    if (version <= 11) return version;
    if (samples.get(version)!.some(drawsInColour)) return version;
  }
  return 11;
}

let loading: Promise<EmojiSet> | null = null;

/** Every emoji by group (loaded once, the first time it's asked for). */
export function loadEmoji(): Promise<EmojiSet> {
  loading ??= import('emojibase-data/en/data.json')
    .then(({ default: data }) => {
      const raw = data as unknown as RawEmoji[];
      const newest = newestDrawn(raw);
      const groups: EmojiGroup[] = GROUPS.map(({ key, label, icon }) => ({ key, label, icon, emoji: [] }));
      const byGroup = new Map(GROUPS.map((g, i) => [g.group, groups[i]!]));
      const byChar = new Map<string, PickerEmoji>();
      for (const e of [...raw].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
        const group = e.group === undefined ? undefined : byGroup.get(e.group);
        if (!group || e.version > newest) continue;
        // One tone for the whole emoji (people together with different tones aren't offered).
        const skins = (e.skins ?? []).filter((s) => typeof s.tone === 'number').sort((a, b) => (a.tone as number) - (b.tone as number)).map((s) => s.emoji);
        const item: PickerEmoji = { emoji: e.emoji, label: e.label, tags: e.tags ?? [], ...(skins.length === 5 ? { skins } : {}) };
        group.emoji.push(item);
        byChar.set(e.emoji, item);
        for (const skin of item.skins ?? []) byChar.set(skin, item);
      }
      return { groups, byChar };
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** The emoji whose name or words start with what's typed (all of the words), best first: its very name, then names starting with it. */
export function searchEmoji(set: EmojiSet, query: string, limit = 120): PickerEmoji[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const term = words.join(' ');
  const found: { emoji: PickerEmoji; rank: number }[] = [];
  for (const group of set.groups) {
    for (const emoji of group.emoji) {
      const label = emoji.label.toLowerCase();
      const parts = label.split(/[\s:,-]+/);
      if (!words.every((w) => parts.some((p) => p.startsWith(w)) || emoji.tags.some((t) => t.startsWith(w)))) continue;
      found.push({ emoji, rank: label === term ? 0 : label.startsWith(term) ? 1 : parts.some((p) => p.startsWith(words[0]!)) ? 2 : 3 });
    }
  }
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((f) => f.emoji);
}

/** The emoji in the person's skin tone (0: the default yellow). */
export const inTone = (emoji: PickerEmoji, tone: number): string => (tone > 0 && emoji.skins ? emoji.skins[tone - 1]! : emoji.emoji);

// ---- Kept in this browser ----------------------------------------------------------------

const RECENT_KEY = 'liferos.emoji.recent.v1';
const TONE_KEY = 'liferos.emoji.tone.v1';
const RECENT_MAX = 24;

/** The emoji used most recently, newest first. */
export function recentEmoji(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string').slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

export function rememberEmoji(emoji: string): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...recentEmoji().filter((e) => e !== emoji)].slice(0, RECENT_MAX)));
  } catch {
    /* not kept: the picker still works */
  }
}

export function skinTone(): number {
  try {
    const tone = Number(localStorage.getItem(TONE_KEY));
    return tone >= 1 && tone <= 5 ? tone : 0;
  } catch {
    return 0;
  }
}

export function setSkinTone(tone: number): void {
  try {
    localStorage.setItem(TONE_KEY, String(tone));
  } catch {
    /* not kept */
  }
}

/** Puts text where the cursor is in a text box (instead of what's selected): the new value, and where the cursor goes after it. */
export function insertAtCursor(box: HTMLTextAreaElement | HTMLInputElement | null, value: string, text: string): { value: string; caret: number } {
  const start = box?.selectionStart ?? value.length;
  const end = box?.selectionEnd ?? start;
  return { value: value.slice(0, start) + text + value.slice(end), caret: start + text.length };
}
