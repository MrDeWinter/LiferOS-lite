import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';

/**
 * Marks a text range as anchored to a comment thread. The comment's own text/author/
 * resolved state lives in DocumentNote.comments, keyed by `commentId`; this mark only
 * carries the id and the highlight styling so the anchor survives edits/reloads.
 */
export const CommentMark = Mark.create({
  name: 'comment',
  // Typing right after commented words doesn't join the comment, and two comments may cover the same words.
  inclusive: false,
  excludes: '',

  addAttributes() {
    return {
      commentId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-comment-id'),
        renderHTML: (attributes) => ({ 'data-comment-id': attributes.commentId })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-comment-id]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes, { class: 'doc-comment-anchor' }), 0];
  }
});

/** A bordered callout block (tip/warning-style box) wrapping one or more block nodes. */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      icon: {
        default: '💡',
        parseHTML: (element) => element.getAttribute('data-icon'),
        renderHTML: (attributes) => ({ 'data-icon': attributes.icon })
      }
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="callout"]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, { 'data-type': 'callout', class: 'doc-callout' }),
      ['span', { class: 'doc-callout-icon', contenteditable: 'false' }, node.attrs.icon],
      ['div', { class: 'doc-callout-content' }, 0]
    ];
  }
});

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    paragraphFormat: {
      /** Aligns the paragraphs and headings in the selection. */
      setTextAlign: (align: TextAlign) => ReturnType;
      /** Moves them in (+1) or out (-1) by one step. */
      changeIndent: (step: 1 | -1) => ReturnType;
      /** Their line spacing (1 = single); null = the page's own. */
      setParagraphSpacing: (lineHeight: number | null) => ReturnType;
    };
    pageBreak: {
      setPageBreak: () => ReturnType;
    };
  }
}

export type TextAlign = 'left' | 'center' | 'right' | 'justify';
const ALIGNS: TextAlign[] = ['left', 'center', 'right', 'justify'];
const BLOCKS = ['paragraph', 'heading'];
/** One indent step, as in Word and Google Docs (half an inch, about 1.27 cm). */
const INDENT_EM = 2.5;
const MAX_INDENT = 8;

/**
 * Format → Align & indent and Line spacing for paragraphs and headings: kept as attributes of the block and written
 * into the page's HTML as plain styles (text-align, margin-left, line-height), so other apps, Google Docs and Word
 * read them as they are.
 */
export const ParagraphFormat = Extension.create({
  name: 'paragraphFormat',

  addGlobalAttributes() {
    return [
      {
        types: BLOCKS,
        attributes: {
          textAlign: {
            default: null,
            parseHTML: (element) => {
              const align = element.style.textAlign as TextAlign;
              return ALIGNS.includes(align) && align !== 'left' ? align : null;
            },
            renderHTML: (attributes) => (attributes.textAlign ? { style: `text-align: ${attributes.textAlign}` } : {}),
          },
          indent: {
            default: 0,
            parseHTML: (element) => {
              const step = Number(element.getAttribute('data-indent'));
              if (Number.isFinite(step) && step > 0) return Math.min(MAX_INDENT, Math.round(step));
              return 0;
            },
            renderHTML: (attributes) =>
              attributes.indent > 0 ? { 'data-indent': String(attributes.indent), style: `margin-left: ${attributes.indent * INDENT_EM}em` } : {},
          },
          lineHeight: {
            default: null,
            parseHTML: (element) => {
              const value = Number(element.style.lineHeight);
              return Number.isFinite(value) && value >= 0.8 && value <= 4 ? value : null;
            },
            renderHTML: (attributes) => (attributes.lineHeight ? { style: `line-height: ${attributes.lineHeight}` } : {}),
          },
        },
      },
    ];
  },

  addCommands() {
    const eachBlock =
      (change: (attrs: Record<string, unknown>) => Record<string, unknown> | null) =>
      ({ tr, state, dispatch }: { tr: import('@tiptap/pm/state').Transaction; state: import('@tiptap/pm/state').EditorState; dispatch?: (tr: import('@tiptap/pm/state').Transaction) => void }) => {
        let changed = false;
        const { from, to } = state.selection;
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (!BLOCKS.includes(node.type.name)) return;
          const next = change(node.attrs);
          if (!next) return;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...next });
          changed = true;
        });
        if (changed && dispatch) dispatch(tr);
        return changed;
      };
    return {
      setTextAlign: (align) => eachBlock(() => ({ textAlign: align === 'left' ? null : align })),
      changeIndent: (step) =>
        eachBlock((attrs) => {
          const now = Number(attrs.indent) || 0;
          const next = Math.max(0, Math.min(MAX_INDENT, now + step));
          return next === now ? null : { indent: next };
        }),
      setParagraphSpacing: (lineHeight) => eachBlock(() => ({ lineHeight })),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-l': () => this.editor.commands.setTextAlign('left'),
      'Mod-Shift-e': () => this.editor.commands.setTextAlign('center'),
      'Mod-Shift-r': () => this.editor.commands.setTextAlign('right'),
      'Mod-Shift-j': () => this.editor.commands.setTextAlign('justify'),
      'Mod-]': () => this.editor.commands.changeIndent(1),
      'Mod-[': () => this.editor.commands.changeIndent(-1),
    };
  },
});

/** Insert → Page break (Ctrl+Enter): where printing, PDF and Word start a new page. */
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,
  // Ahead of the hard break, which also answers Ctrl+Enter.
  priority: 1000,

  parseHTML() {
    return [{ tag: 'div[data-type="page-break"]' }, { tag: 'hr[data-type="page-break"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'page-break', class: 'doc-page-break', style: 'page-break-after: always; break-after: page' })];
  },

  addCommands() {
    return {
      setPageBreak:
        () =>
        ({ chain }) =>
          chain().insertContent({ type: this.name }).createParagraphNear().run(),
    };
  },

  addKeyboardShortcuts() {
    return { 'Mod-Enter': () => this.editor.commands.setPageBreak() };
  },
});
