/**
 * Chance in the games is fixed by the run's seed: the same run, place and roll always come out the same, so reloading
 * a page or opening the run in another window never rolls again.
 */

/** A 32-bit hash of text (FNV-1a). */
export function hashText(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A number from 0 (inclusive) to 1 (exclusive), the same every time for the same seed and label. */
export function chance(seed: string, label: string): number {
  let t = (hashText(`${seed}|${label}`) + 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** The list in an order fixed by the seed and label. */
export function shuffled<T>(items: readonly T[], seed: string, label: string): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(chance(seed, `${label}:${i}`) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** One of the items, fixed by the seed and label. */
export const pick = <T>(items: readonly T[], seed: string, label: string): T => items[Math.floor(chance(seed, label) * items.length)];
