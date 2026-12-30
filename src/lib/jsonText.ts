/**
 * The online database keeps what LiferOS saves as jsonb, which refuses the NUL character (U+0000, written \u0000 in JSON):
 * one stray NUL in a page, a note or a board made the whole save fail with "unsupported Unicode escape sequence". It is
 * never text a person meant (it is what a UTF-16 file read as UTF-8 leaves between letters, or a leftover of a program's
 * own marker), so it is taken out of what is sent. A typed backslash followed by "u0000" is different text and stays.
 */
export function withoutNul(json: string): string {
  // Only an escape that begins a run of backslashes counts, and an even number of backslashes before it is just
  // escaped backslashes (the text "\u0000"), not a NUL.
  return json.includes('\\u0000') ? json.replace(/(?<!\\)((?:\\\\)*)\\u0000/g, '$1') : json;
}

/**
 * A value as JSON with every object's keys in order, for telling whether two copies say the same thing. The online
 * database keeps jsonb, which hands objects back with their keys in its own order, so a plain JSON.stringify of a row
 * as saved and as read back never matched: comparing that way made the Academy's progress row save itself again on
 * every copy that came back, millions of times (2026-12-09). Use this, never JSON.stringify, to compare a copy that
 * went through the database. Like JSON.stringify, it leaves out undefined fields.
 */
export function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) out[k] = (v as Record<string, unknown>)[k];
    return out;
  });
}

/** Plain text without NULs (for what is about to be turned into a page or a note). */
// eslint-disable-next-line no-control-regex
export const withoutNulChars = (text: string): string => text.replace(/\u0000/g, '');
