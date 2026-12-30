import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion, { type SuggestionKeyDownProps, type SuggestionProps } from '@tiptap/suggestion';
import { useSyncExternalStore } from 'react';
import { topTypeOf, type Card, type World } from './model';
import { worldsNav } from './nav';
import { cardById, worldById, worldsState } from './store';

/**
 * A world's cards linked from ordinary Pages. A page belongs to no world, so `@` in a page picks among the
 * cards of every world the person can open (the world they last had open first), and the link is kept as
 * `<span data-world-ref="<world>/<card>">` around the words. Clicking one (with Ctrl or ⌘ while writing) opens the card
 * in Pages → Worlds. Agents read it as `[words](worldcard:<world>/<card>)` (connector/markdown.ts).
 */

export interface WorldRefItem {
  worldId: string;
  cardId: string;
  name: string;
  /** The world's name, and the card's type. */
  hint: string;
}

/** A link's `<world>/<card>`, read back; null when it isn't one. */
export function parseWorldRef(ref: string | null | undefined): { worldId: string; cardId: string } | null {
  const m = /^([A-Za-z0-9_.:-]{1,80})\/([A-Za-z0-9_.:-]{1,80})$/.exec(ref ?? '');
  return m ? { worldId: m[1]!, cardId: m[2]! } : null;
}

/**
 * Cards for the picker: those whose name or aliases match, best first (a name that starts with it before one that
 * has it), at most eight; an empty query lists the world last open. Pure apart from what it's given.
 */
export function findWorldCards(query: string, worlds: readonly World[], cards: readonly Card[], firstWorld: string | null = null, most = 8): WorldRefItem[] {
  const q = query.trim().toLowerCase();
  const byId = new Map(worlds.map((w) => [w.id, w]));
  const score = (c: Card) => {
    const names = [c.name, ...c.aliases].map((n) => n.toLowerCase());
    if (!q) return c.worldId === firstWorld ? 1 : 0;
    if (names.some((n) => n === q)) return 4;
    if (names.some((n) => n.startsWith(q))) return 3;
    if (names.some((n) => n.split(/\s+/).some((w) => w.startsWith(q)))) return 2;
    return names.some((n) => n.includes(q)) ? 1 : 0;
  };
  return cards
    .filter((c) => !c.archived && byId.has(c.worldId))
    .map((c) => ({ c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || Number(b.c.worldId === firstWorld) - Number(a.c.worldId === firstWorld) || a.c.name.localeCompare(b.c.name))
    .slice(0, most)
    .map(({ c }) => {
      const w = byId.get(c.worldId)!;
      return { worldId: c.worldId, cardId: c.id, name: c.name, hint: `${topTypeOf(w.types, c.typeId)?.name ?? 'Card'} in ${w.name}` };
    });
}

// ---- The picker's state, for the page to draw ----

export interface WorldRefPicker {
  items: WorldRefItem[];
  selected: number;
  rect: DOMRect | null;
  query: string;
  choose: (item: WorldRefItem) => void;
}
let picker: WorldRefPicker | null = null;
const listeners = new Set<() => void>();
const tell = (next: WorldRefPicker | null) => {
  picker = next;
  listeners.forEach((l) => l());
};
export const useWorldRefPicker = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => picker,
    () => null,
  );

// ---- The editor's parts ----

export const WorldRef = Mark.create({
  name: 'worldRef',
  inclusive: false,
  excludes: '',
  addAttributes() {
    return {
      ref: {
        default: null,
        parseHTML: (el) => (parseWorldRef(el.getAttribute('data-world-ref')) ? el.getAttribute('data-world-ref') : null),
        renderHTML: (attrs) => (attrs.ref ? { 'data-world-ref': attrs.ref } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-world-ref]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'world-ref' }), 0];
  },
});

export const WorldRefPicking = Extension.create({
  name: 'worldRefPicking',
  addProseMirrorPlugins() {
    let open: { props: SuggestionProps<WorldRefItem, WorldRefItem>; selected: number } | null = null;
    const show = () => {
      if (!open) return tell(null);
      const p = open;
      tell({ items: p.props.items, selected: p.selected, rect: p.props.clientRect?.() ?? null, query: p.props.query, choose: (item) => p.props.command(item) });
    };
    return [
      Suggestion<WorldRefItem, WorldRefItem>({
        editor: this.editor,
        char: '@',
        allowSpaces: true,
        pluginKey: new PluginKey('worldRefPicker'),
        // Nothing to pick from without a world: an @ in a page stays an @.
        allow: () => worldsState().worlds.length > 0,
        items: ({ query }) => (/\s\s$/.test(query) ? [] : findWorldCards(query, worldsState().worlds, worldsState().items.filter((i): i is Card => i.kind === 'card'), worldsNav().worldId)),
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              { type: 'text', text: props.name, marks: [{ type: 'worldRef', attrs: { ref: `${props.worldId}/${props.cardId}` } }] },
              { type: 'text', text: ' ' },
            ])
            .run();
        },
        render: () => ({
          onStart: (props) => {
            open = { props, selected: 0 };
            show();
          },
          onUpdate: (props) => {
            open = { props, selected: Math.min(open?.selected ?? 0, Math.max(0, props.items.length - 1)) };
            show();
          },
          onKeyDown: ({ event }: SuggestionKeyDownProps) => {
            if (!open) return false;
            const n = open.props.items.length;
            if (event.key === 'Escape') {
              open = null;
              show();
              return true;
            }
            if (!n) return false;
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              open.selected = (open.selected + (event.key === 'ArrowDown' ? 1 : n - 1)) % n;
              show();
              return true;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
              open.props.command(open.props.items[open.selected]!);
              return true;
            }
            return false;
          },
          onExit: () => {
            open = null;
            show();
          },
        }),
      }),
    ];
  },
});

/** What a link in a page points at now: its card and world, or why it can't be opened. */
export function worldRefTarget(ref: string | null | undefined): { world: World; card: Card } | { problem: string } {
  const r = parseWorldRef(ref);
  if (!r) return { problem: 'That isn’t a link to a world’s card.' };
  const world = worldById(r.worldId);
  if (!world) return { problem: 'That world isn’t one you can open (it may not be shared with you, or it’s gone).' };
  const card = cardById(r.cardId);
  if (!card || card.worldId !== world.id) return { problem: `That card isn’t in ${world.name} any more.` };
  return { world, card };
}
