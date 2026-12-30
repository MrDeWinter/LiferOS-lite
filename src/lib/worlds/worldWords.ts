import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { findWords, type WordIndex } from './dictionary';

/**
 * The world's own words in a card's or chapter's text: each one written that's in one of the world's
 * languages is drawn with a light dotted line and carries `data-world-word`, so the card editor shows its meaning on
 * hover. Never saved: decorations only, worked out from the text as it is.
 */

const KEY = new PluginKey('worldWords');

function decorate(doc: PMNode, index: WordIndex): DecorationSet {
  if (!index.pattern) return DecorationSet.empty;
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText || !node.text) return;
    // Not inside a link to a card (the card's name wins).
    if (node.marks.some((m) => m.type.name === 'worldLink' || m.type.name === 'link')) return;
    for (const w of findWords(node.text, index)) decos.push(Decoration.inline(pos + w.from, pos + w.to, { class: 'world-word-mark', 'data-world-word': w.lower }));
  });
  return DecorationSet.create(doc, decos);
}

export const WorldWords = Extension.create<{ index: () => WordIndex }>({
  name: 'worldWords',
  addOptions() {
    return { index: () => ({ byLower: new Map(), pattern: null }) };
  },
  addProseMirrorPlugins() {
    const index = this.options.index;
    return [
      new Plugin({
        key: KEY,
        state: {
          init: (_c, state) => decorate(state.doc, index()),
          apply: (tr, old, _o, state) => (tr.docChanged || tr.getMeta(KEY) ? decorate(state.doc, index()) : old),
        },
        props: { decorations: (state) => KEY.getState(state) },
      }),
    ];
  },
});

/** Redraws the words after the world's languages changed. */
export function refreshWorldWords(view: { dispatch: (tr: unknown) => void; state: { tr: { setMeta: (k: unknown, v: unknown) => unknown } } } | null | undefined): void {
  if (!view) return;
  try {
    view.dispatch(view.state.tr.setMeta(KEY, 'refresh'));
  } catch {
    // the editor closed
  }
}
