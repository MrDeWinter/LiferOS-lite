import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { findNames, type NameIndex } from './names';

/**
 * Worlds in the editor (a card's text now; chapters in Stage 4):
 *
 * - `worldLink`: a link made by hand, a mark on the words as written, kept in the text as `<span data-card="id">`.
 * - Names that link by themselves: every card's name and aliases found in the text (names.ts), drawn as decorations,
 *   never saved. Only each card's first mention in the text is underlined in its type's colour; later ones show a
 *   dotted line on hover. Links made by hand count in that order too.
 * - Spotted names: words that look like names but aren't cards yet (spotNames), drawn with a dashed line.
 * - `@`: a picker of the world's cards (the React side draws it through `onPicker`).
 *
 * The world's names come from `source`, asked each time the text changes; `refreshWorldLinks` redraws after the
 * world's cards change.
 */

export interface WorldLinksSource {
  index: () => NameIndex;
  /** The colour (a CSS value) of a card's type. */
  colorOf: (cardId: string) => string;
  /** Names kept plain in this text (lower case), and the card whose text this is (it doesn't link to itself). */
  unlinked: () => ReadonlySet<string>;
  selfId: () => string | null;
  /** Names that aren't cards yet, as written. */
  spotted: () => readonly string[];
  /** The @ picker: what matches a query (React draws it), and what to do with a pick. */
  pick: (query: string) => PickItem[];
  onPicker: (picker: PickerState | null) => void;
  /** Makes a card for a pick "Make …": answers its id (saving goes on in the background). */
  make: (name: string, typeId: string) => string | null;
}

export type PickItem = { kind: 'card'; cardId: string; name: string; hint: string } | { kind: 'make'; name: string; typeId: string; typeName: string };

export interface PickerState {
  items: PickItem[];
  selected: number;
  rect: DOMRect | null;
  query: string;
  choose: (item: PickItem) => void;
}

const KEY = new PluginKey('worldLinks');

export const WorldLink = Mark.create({
  name: 'worldLink',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return {
      cardId: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-card'),
        renderHTML: (attrs) => (attrs.cardId ? { 'data-card': attrs.cardId } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-card]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'world-link' }), 0];
  },
});

interface Piece {
  from: number;
  to: number;
  cardId?: string;
  spot?: string;
  byHand?: boolean;
}

function decorate(doc: PMNode, source: WorldLinksSource): DecorationSet {
  const index = source.index();
  const self = source.selfId();
  const unlinked = source.unlinked();
  const spotted = source.spotted();
  const spotPattern = spotted.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(${[...spotted].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'gu')
    : null;
  const decos: Decoration[] = [];
  const seen = new Set<string>();
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // The block's text, where each character sits in the document, and the parts linked by hand.
    let text = '';
    const at: number[] = [];
    const byHand: Piece[] = [];
    node.forEach((child, offset) => {
      if (!child.isText || !child.text) return;
      const start = pos + 1 + offset;
      const link = child.marks.find((m) => m.type.name === 'worldLink');
      if (link?.attrs.cardId) {
        const last = byHand[byHand.length - 1];
        if (last && last.to === start && last.cardId === link.attrs.cardId) last.to = start + child.text.length;
        else byHand.push({ from: start, to: start + child.text.length, cardId: String(link.attrs.cardId), byHand: true });
      }
      for (let i = 0; i < child.text.length; i += 1) at.push(start + i);
      text += link ? ' '.repeat(child.text.length) : child.text; // linked words aren't searched again
    });
    const pieces: Piece[] = [...byHand];
    for (const m of findNames(text, index)) {
      if (m.cardId === self || unlinked.has(m.text.toLowerCase()) || unlinked.has(text.slice(m.from, m.to).toLowerCase())) continue;
      pieces.push({ from: at[m.from]!, to: at[m.to - 1]! + 1, cardId: m.cardId });
    }
    if (spotPattern) {
      spotPattern.lastIndex = 0;
      let s: RegExpExecArray | null;
      while ((s = spotPattern.exec(text))) {
        const from = at[s.index]!;
        const to = at[s.index + s[0].length - 1]! + 1;
        if (!pieces.some((p) => p.from < to && from < p.to)) pieces.push({ from, to, spot: s[0] });
      }
    }
    pieces.sort((a, b) => a.from - b.from);
    for (const p of pieces) {
      if (p.spot) {
        decos.push(Decoration.inline(p.from, p.to, { class: 'world-spot', 'data-spot': p.spot }));
        continue;
      }
      const first = !seen.has(p.cardId!);
      seen.add(p.cardId!);
      decos.push(
        Decoration.inline(p.from, p.to, {
          class: `world-name ${first ? 'world-name--first' : 'world-name--later'}`,
          'data-world-card': p.cardId!,
          ...(p.byHand ? {} : { 'data-auto': '' }),
          style: `--world-tone: ${source.colorOf(p.cardId!)}`,
        }),
      );
    }
    return false;
  });
  return DecorationSet.create(doc, decos);
}

/** Redraws the names after the world's cards (or the spotted names) changed. */
export function refreshWorldLinks(view: { dispatch: (tr: unknown) => void; state: { tr: { setMeta: (k: unknown, v: unknown) => unknown } } } | null | undefined): void {
  if (!view) return;
  try {
    view.dispatch(view.state.tr.setMeta(KEY, 'refresh'));
  } catch {
    // the editor is being taken down
  }
}

export const WorldLinks = Extension.create<{ source: WorldLinksSource | null }>({
  name: 'worldLinks',
  addOptions() {
    return { source: null };
  },
  addExtensions() {
    return [WorldLink];
  },
  addProseMirrorPlugins() {
    const source = this.options.source;
    if (!source) return [];
    const editor = this.editor;
    let picker: { props: SuggestionProps<PickItem, PickItem>; selected: number } | null = null;
    const show = () => {
      if (!picker) return source.onPicker(null);
      const p = picker;
      source.onPicker({ items: p.props.items, selected: p.selected, rect: p.props.clientRect?.() ?? null, query: p.props.query, choose: (item) => p.props.command(item) });
    };
    return [
      new Plugin({
        key: KEY,
        state: {
          init: (_, state) => decorate(state.doc, source),
          apply: (tr, old, _oldState, state) => (tr.docChanged || tr.getMeta(KEY) ? decorate(state.doc, source) : old.map(tr.mapping, tr.doc)),
        },
        props: {
          decorations: (state) => KEY.getState(state) as DecorationSet,
        },
      }),
      Suggestion<PickItem, PickItem>({
        editor,
        char: '@',
        allowSpaces: true,
        pluginKey: new PluginKey('worldPicker'),
        items: ({ query }) => (/\s\s$/.test(query) ? [] : source.pick(query)),
        command: ({ editor: ed, range, props }) => {
          const cardId = props.kind === 'card' ? props.cardId : source.make(props.name, props.typeId);
          if (!cardId) return;
          ed.chain()
            .focus()
            .insertContentAt(range, [
              { type: 'text', text: props.name, marks: [{ type: 'worldLink', attrs: { cardId } }] },
              { type: 'text', text: ' ' },
            ])
            .run();
        },
        render: () => ({
          onStart: (props) => {
            picker = { props, selected: 0 };
            show();
          },
          onUpdate: (props) => {
            picker = { props, selected: Math.min(picker?.selected ?? 0, Math.max(0, props.items.length - 1)) };
            show();
          },
          onKeyDown: ({ event }: SuggestionKeyDownProps) => {
            if (!picker) return false;
            const n = picker.props.items.length;
            if (event.key === 'Escape') {
              picker = null;
              show();
              return true;
            }
            if (!n) return false;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              picker.selected = (picker.selected + (event.key === 'ArrowDown' ? 1 : n - 1)) % n;
              show();
              return true;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              picker.props.command(picker.props.items[picker.selected]!);
              return true;
            }
            return false;
          },
          onExit: () => {
            picker = null;
            show();
          },
        }),
      }),
    ];
  },
});
