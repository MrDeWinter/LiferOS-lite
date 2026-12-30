import React, { useEffect, useRef, useState } from 'react';
import { mergeAttributes, Node, type Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { usePeople } from '../../lib/people';
import { typeOf } from '../../lib/worlds/model';
import { useOpenWorld } from '../../lib/worlds/useWorld';
import { CardFace } from './WorldIcon';

/**
 * A conversation in a card's or chapter's text: lines of dialogue, each with who says it, written from the
 * keyboard. Enter starts the next line with the other speaker, Tab changes who's speaking, Enter on an empty line
 * leaves the conversation. Kept as real text, so names link, words count and readers get it:
 * `<div data-world-conversation><p data-speaker="card:<id>|name:<who>" data-name="Mira">…</p>…</div>`.
 */

/** Who a speaker is: a card of the world, a name of its own, or nobody yet. */
export function speakerOf(attr: string): { cardId?: string; name?: string } {
  if (attr.startsWith('card:')) return { cardId: attr.slice(5) };
  if (attr.startsWith('name:')) return { name: attr.slice(5) };
  return {};
}

const LineView: React.FC<NodeViewProps> = ({ node, updateAttributes, editor }) => {
  const { me } = usePeople();
  const ow = useOpenWorld(me.id);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const box = useRef<HTMLSpanElement>(null);
  const who = speakerOf(String(node.attrs.speaker ?? ''));
  const card = who.cardId ? ow?.byId.get(who.cardId) : undefined;
  const name = card?.name ?? who.name ?? '';
  // Keep the name written beside the speaker for readers of the bare text (books, Markdown).
  useEffect(() => {
    if (card && node.attrs.name !== card.name && editor.isEditable) queueMicrotask(() => updateAttributes({ name: card.name }));
  }, [card?.name]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => box.current && !box.current.contains(e.target as globalThis.Node) && setOpen(false);
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);
  const query = q.trim().toLowerCase();
  const people = (ow?.cards ?? [])
    .filter((c) => !query || c.name.toLowerCase().includes(query) || c.aliases.some((a) => a.toLowerCase().includes(query)))
    .sort((a, b) => Number(!/charac|person|people/i.test(typeOf(ow!.world, a.typeId)?.name ?? '')) - Number(!/charac|person|people/i.test(typeOf(ow!.world, b.typeId)?.name ?? '')) || a.name.localeCompare(b.name))
    .slice(0, 8);
  return (
    <NodeViewWrapper as="p" className="world-line" data-speaker={node.attrs.speaker || undefined}>
      <span ref={box} className="world-line__who" contentEditable={false}>
        <button type="button" className={`world-line__speaker${name ? '' : ' world-line__speaker--none'}`} disabled={!editor.isEditable} onClick={() => setOpen(!open)} title={editor.isEditable ? 'Who says it (Tab changes it)' : undefined}>
          {card && ow ? <CardFace card={card} type={typeOf(ow.world, card.typeId)} size={18} /> : null}
          {name || 'Who?'}
        </button>
        {open && (
          <span className="menu-surface world-line__menu" role="listbox">
            <input
              className="crm-input"
              autoFocus
              placeholder="A card, or a name"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') setOpen(false);
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (people[0] && query) updateAttributes({ speaker: `card:${people[0].id}`, name: people[0].name });
                  else if (q.trim()) updateAttributes({ speaker: `name:${q.trim().slice(0, 60)}`, name: q.trim().slice(0, 60) });
                  setOpen(false);
                  setQ('');
                  editor.commands.focus();
                }
              }}
            />
            {people.map((c) => (
              <button
                key={c.id}
                type="button"
                className="menu-item"
                onClick={() => {
                  updateAttributes({ speaker: `card:${c.id}`, name: c.name });
                  setOpen(false);
                  setQ('');
                  editor.commands.focus();
                }}
              >
                <CardFace card={c} type={typeOf(ow!.world, c.typeId)} size={18} /> {c.name}
              </button>
            ))}
            {q.trim() && !people.some((c) => c.name.toLowerCase() === query) && (
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  updateAttributes({ speaker: `name:${q.trim().slice(0, 60)}`, name: q.trim().slice(0, 60) });
                  setOpen(false);
                  setQ('');
                }}
              >
                “{q.trim()}” (just a name)
              </button>
            )}
          </span>
        )}
      </span>
      <NodeViewContent as={'span' as 'div'} className="world-line__text" />
    </NodeViewWrapper>
  );
};

export const ConversationLine = Node.create({
  name: 'conversationLine',
  content: 'inline*',
  defining: true,
  addAttributes() {
    return {
      speaker: { default: '', parseHTML: (el) => el.getAttribute('data-speaker') ?? '', renderHTML: (a) => (a.speaker ? { 'data-speaker': a.speaker } : {}) },
      name: { default: '', parseHTML: (el) => el.getAttribute('data-name') ?? '', renderHTML: (a) => (a.name ? { 'data-name': a.name } : {}) },
    };
  },
  parseHTML() {
    return [{ tag: 'p', context: 'worldConversation/', priority: 60 }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['p', mergeAttributes(HTMLAttributes), 0];
  },
  addNodeView() {
    return ReactNodeViewRenderer(LineView);
  },
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name !== 'conversationLine') return false;
        const convDepth = $from.depth - 1;
        const conv = $from.node(convDepth);
        // An empty line: leave the conversation, with a paragraph after it.
        if (!$from.parent.textContent.length) {
          return editor
            .chain()
            .command(({ tr, state }) => {
              const after = $from.after(convDepth);
              if (conv.childCount > 1) tr.delete($from.before(), $from.after());
              const at = tr.mapping.map(after);
              tr.insert(at, state.schema.nodes.paragraph!.create());
              tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
              return true;
            })
            .run();
        }
        // The next line goes to whoever spoke before this one (a back and forth), else to nobody yet.
        const index = $from.index(convDepth);
        const mine = String($from.parent.attrs.speaker ?? '');
        const before = index > 0 ? conv.child(index - 1) : null;
        const next = before && before.attrs.speaker !== mine ? before.attrs : { speaker: '', name: '' };
        return editor.chain().splitBlock().updateAttributes('conversationLine', { speaker: next.speaker, name: next.name }).run();
      },
      Tab: ({ editor }) => {
        const { $from } = editor.state.selection;
        if ($from.parent.type.name !== 'conversationLine') return false;
        // The speakers of this conversation in turn.
        const conv = $from.node($from.depth - 1);
        const seen: { speaker: string; name: string }[] = [];
        conv.forEach((line) => {
          if (line.attrs.speaker && !seen.some((s) => s.speaker === line.attrs.speaker)) seen.push({ speaker: line.attrs.speaker, name: line.attrs.name });
        });
        if (seen.length < 2) return true;
        const at = seen.findIndex((s) => s.speaker === $from.parent.attrs.speaker);
        const next = seen[(at + 1) % seen.length]!;
        return editor.commands.updateAttributes('conversationLine', next);
      },
      'Shift-Tab': ({ editor }) => editor.state.selection.$from.parent.type.name === 'conversationLine',
    };
  },
});

export const WorldConversation = Node.create({
  name: 'worldConversation',
  group: 'block',
  content: 'conversationLine+',
  defining: true,
  addStorage() {
    return { ask: null as (() => void) | null };
  },
  parseHTML() {
    return [{ tag: 'div[data-world-conversation]' }];
  },
  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-world-conversation': '', class: 'world-conversation' }), 0];
  },
});

/** Puts an empty conversation where the cursor is, with the cursor in its first line. */
export function insertConversation(editor: Editor): boolean {
  if (!editor.chain().focus().insertContent({ type: 'worldConversation', content: [{ type: 'conversationLine', attrs: { speaker: '', name: '' } }] }).run()) return false;
  // insertContent leaves the cursor after the block: into the conversation just put in (the last one before it).
  const { doc, selection } = editor.state;
  let at = -1;
  doc.nodesBetween(0, selection.from, (node, pos) => {
    if (node.type.name === 'worldConversation') at = pos;
  });
  if (at < 0) return true;
  editor.commands.setTextSelection(at + 2);
  // The line's view is drawn a moment later, and the "/" menu's focus reads the browser's caret, which had nowhere to
  // be in it yet (it fell after the block): once drawn, the cursor goes into the first line again.
  const place = () => {
    if (!editor.isDestroyed && editor.state.doc.nodeAt(at)?.type.name === 'worldConversation') editor.chain().focus(at + 2).run();
  };
  requestAnimationFrame(() => requestAnimationFrame(place));
  return true;
}
