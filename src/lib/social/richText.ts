/**
 * A message cut into the pieces a network shows differently: plain words, web addresses, #hashtags and @mentions.
 * The preview draws them the way the networks do (links and tags in colour). Writing it back gives the same text.
 */

export type RichKind = 'plain' | 'link' | 'tag' | 'mention';
export interface RichPiece {
  text: string;
  kind: RichKind;
}

const TOKEN = /(https?:\/\/[^\s<>"']+)|(#[\p{L}\p{N}_]*\p{L}[\p{L}\p{N}_]*)|(@[A-Za-z0-9_][A-Za-z0-9_.-]*(?:@[A-Za-z0-9.-]+)?)/gu;
const TRAILING = /[.,;:!?)\]]+$/;

export function richText(text: string): RichPiece[] {
  const pieces: RichPiece[] = [];
  let last = 0;
  const push = (piece: RichPiece) => {
    if (!piece.text) return;
    const before = pieces[pieces.length - 1];
    if (before && before.kind === 'plain' && piece.kind === 'plain') before.text += piece.text;
    else pieces.push(piece);
  };
  for (const m of text.matchAll(TOKEN)) {
    const index = m.index ?? 0;
    push({ text: text.slice(last, index), kind: 'plain' });
    let token = m[0];
    const kind: RichKind = m[1] ? 'link' : m[2] ? 'tag' : 'mention';
    // Punctuation after an address or a name belongs to the sentence, not to it.
    const tail = kind === 'link' || kind === 'mention' ? (TRAILING.exec(token)?.[0] ?? '') : '';
    if (tail) token = token.slice(0, token.length - tail.length);
    push({ text: token, kind });
    push({ text: tail, kind: 'plain' });
    last = index + m[0].length;
  }
  push({ text: text.slice(last), kind: 'plain' });
  return pieces;
}
