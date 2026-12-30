import { Mark, mergeAttributes } from '@tiptap/core';

/**
 * Spoilers: words in a card or a chapter marked for readers of a published site. `blur` shows them blurred
 * until a reader taps them; `hide` leaves them out of every site. Collaborators always see them (the editor only
 * marks them), and books are the author's own, so they keep them. Written `<span data-spoiler="blur|hide">`.
 */
export type SpoilerKind = 'blur' | 'hide';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    worldSpoiler: {
      setSpoiler: (kind: SpoilerKind) => ReturnType;
      unsetSpoiler: () => ReturnType;
    };
  }
}

export const WorldSpoiler = Mark.create({
  name: 'worldSpoiler',
  inclusive: false,
  excludes: 'worldSpoiler',
  addAttributes() {
    return {
      kind: {
        default: 'blur',
        parseHTML: (el) => (el.getAttribute('data-spoiler') === 'hide' ? 'hide' : 'blur'),
        renderHTML: (attrs) => ({ 'data-spoiler': attrs.kind === 'hide' ? 'hide' : 'blur' }),
      },
    };
  },
  parseHTML() {
    return [{ tag: 'span[data-spoiler]' }];
  },
  renderHTML({ HTMLAttributes }) {
    const hide = HTMLAttributes['data-spoiler'] === 'hide';
    return ['span', mergeAttributes(HTMLAttributes, { class: 'world-spoiler', title: hide ? 'Hidden from readers of published sites' : 'Blurred for readers of published sites until they tap it' }), 0];
  },
  addCommands() {
    return {
      setSpoiler:
        (kind) =>
        ({ commands }) =>
          commands.setMark(this.name, { kind }),
      unsetSpoiler:
        () =>
        ({ commands }) =>
          commands.unsetMark(this.name),
    };
  },
});
