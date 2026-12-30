import { propertiesOf, type Card, type CardType } from './model';
import { findNames, htmlToText, linkedIds, sentenceAround, type NameIndex } from './names';

/**
 * "Mentioned in" (pure): everywhere a world names a card. A card's text names it by a link made by hand or by one of
 * its names found there (the way the editor draws them); a card's reference property points at it ("From: Saltmarch").
 * Archived cards don't count. Later stages add chapters, maps, timelines and trees here.
 */

export interface Mention {
  /** The card that names it. */
  fromId: string;
  via: 'text' | 'property';
  /** The sentence it's named in (text), or the property's name (property). */
  context: string;
  /** How many times that card names it. */
  times: number;
}

/** A card's text, ready to search: plain text, the hand-made links in it, and the text with those links' words blanked (so a name linked by hand isn't counted again as a name found). */
export interface CardText {
  text: string;
  linked: string[];
  /** The same text, the same length, with the words of hand-made links as spaces. */
  unlinked: string;
}

export function textOf(html: string): CardText {
  const blanked = html.replace(/(<span[^>]*data-card="[^"]+"[^>]*>)([^<]*)(<\/span>)/g, (_all, open: string, inner: string, close: string) => open + ' '.repeat([...htmlToText(inner)].length) + close);
  return { text: htmlToText(html), linked: linkedIds(html), unlinked: htmlToText(blanked) };
}

export function cardTexts(cards: readonly Card[]): Map<string, CardText> {
  const out = new Map<string, CardText>();
  for (const c of cards) out.set(c.id, textOf(c.html));
  return out;
}

export function mentionsOf(cardId: string, cards: readonly Card[], types: readonly CardType[], index: NameIndex, texts = cardTexts(cards)): Mention[] {
  const target = cards.find((c) => c.id === cardId);
  if (!target) return [];
  const targetNames = new Set([target.name, ...target.aliases].map((n) => n.toLowerCase()));
  const out: Mention[] = [];
  for (const c of cards) {
    if (c.id === cardId || c.archived) continue;
    const t = texts.get(c.id) ?? textOf(c.html);
    const unlinked = new Set((c.unlinked ?? []).map((n) => n.toLowerCase()));
    const found = findNames(t.unlinked, index).filter((m) => m.cardId === cardId && !unlinked.has(m.text.toLowerCase()));
    const byHand = t.linked.filter((id) => id === cardId).length;
    const times = found.length + byHand;
    if (times > 0) {
      let context = found[0] ? sentenceAround(t.text, found[0].from) : '';
      if (!context && byHand) {
        // A link made by hand on other words ("her father"): find those words in the text.
        const m = new RegExp(`data-card="${cardId}"[^>]*>([^<]{1,120})<`).exec(c.html);
        const words = m?.[1];
        const at = words ? t.text.indexOf(words) : -1;
        context = at >= 0 ? sentenceAround(t.text, at) : '';
      }
      out.push({ fromId: c.id, via: 'text', context, times });
    }
    for (const p of propertiesOf([...types], c.typeId)) {
      if (p.kind !== 'reference') continue;
      const v = c.values[p.id];
      const ids = Array.isArray(v) ? v : typeof v === 'string' ? [v] : [];
      if (ids.includes(cardId)) out.push({ fromId: c.id, via: 'property', context: p.name, times: 1 });
      // A reference written as a name (typed before the card existed) counts once the card has that name.
      else if (ids.some((x) => targetNames.has(String(x).toLowerCase()))) out.push({ fromId: c.id, via: 'property', context: p.name, times: 1 });
    }
  }
  return out.sort((a, b) => b.times - a.times);
}

/** Every link between cards in a world, once each (for the world graph in Stage 3, and the agents' tools). */
export function linksBetween(cards: readonly Card[], types: readonly CardType[], index: NameIndex, texts = cardTexts(cards)): { from: string; to: string }[] {
  const seen = new Set<string>();
  const out: { from: string; to: string }[] = [];
  const add = (a: string, b: string) => {
    if (a === b) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ from: a, to: b });
  };
  const live = new Set(cards.filter((c) => !c.archived).map((c) => c.id));
  for (const c of cards) {
    if (c.archived) continue;
    const t = texts.get(c.id) ?? textOf(c.html);
    for (const m of findNames(t.unlinked, index)) if (live.has(m.cardId)) add(c.id, m.cardId);
    for (const id of t.linked) if (live.has(id)) add(c.id, id);
    for (const p of propertiesOf([...types], c.typeId)) {
      if (p.kind !== 'reference') continue;
      const v = c.values[p.id];
      for (const id of Array.isArray(v) ? v : typeof v === 'string' ? [v] : []) if (live.has(id)) add(c.id, id);
    }
  }
  return out;
}
