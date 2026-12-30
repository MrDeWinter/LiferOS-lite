import React from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  CheckSquare,
  Eraser,
  Highlighter,
  Image as ImageIcon,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  MessageSquarePlus,
  Minus,
  Outdent,
  Plus,
  Printer,
  Redo2,
  Strikethrough,
  Underline,
  Undo2,
} from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { HIGHLIGHTS, TEXT_COLOURS } from './menus/pageMenus';
import { shortcutLabel } from './menus/MenuBar';

/**
 * The formatting bar under a document's menus, as in Word and Google Docs: undo, the paragraph's style, the text's
 * size, bold to strikethrough, colours, link, comment, picture, alignment, lists and indent. It follows the
 * selection on its own, so the page around it doesn't draw again as the cursor moves.
 */

const STYLES = [
  { value: 'p', label: 'Normal text' },
  { value: 'h1', label: 'Heading 1' },
  { value: 'h2', label: 'Heading 2' },
  { value: 'h3', label: 'Heading 3' },
];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];

function Tool({ label, keys, on, disabled, onClick, children }: { label: string; keys?: string; on?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className="btn-modern-ghost doc-tool"
      data-on={on ? '' : undefined}
      aria-pressed={on === undefined ? undefined : on}
      aria-label={label}
      title={keys ? `${label} (${shortcutLabel(keys)})` : label}
      disabled={disabled}
      // Keeps the editor's selection: the click doesn't take the focus away from the page.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Colours({ label, icon, current, colours, noneLabel, onPick, disabled }: { label: string; icon: React.ReactNode; current?: string; colours: { label: string; value: string }[]; noneLabel: string; onPick: (v: string | null) => void; disabled?: boolean }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<button type="button" className="btn-modern-ghost doc-tool" aria-label={label} title={label} disabled={disabled} onMouseDown={(e) => e.preventDefault()} />}>
        <span className="doc-tool-colour">
          {icon}
          <span className="doc-tool-colour-bar" style={{ background: current || 'transparent' }} />
        </span>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto doc-colours" initialFocus={false}>
        <button type="button" className="doc-colour-none" onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(null); setOpen(false); }}>
          {noneLabel}
        </button>
        <div className="doc-colour-grid">
          {colours.map((c) => (
            <button
              key={c.value}
              type="button"
              className="doc-colour"
              title={c.label}
              aria-label={c.label}
              data-on={current === c.value ? '' : undefined}
              style={{ background: c.value }}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPick(c.value);
                setOpen(false);
              }}
            />
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export function DocToolbar({ editor, disabled, onLink, onComment, onImage, onPrint }: { editor: Editor; disabled: boolean; onLink: () => void; onComment: () => void; onImage: () => void; onPrint: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      // An editor being made (a page going live) has no schema for a moment: the bar waits for it.
      if (!e || e.isDestroyed || !e.schema) return null;
      const { $from } = e.state.selection;
      let block: { name: string; level?: number; textAlign?: string } = { name: 'paragraph' };
      for (let d = $from.depth; d > 0; d--) {
        const node = $from.node(d);
        if (node.type.name === 'paragraph' || node.type.name === 'heading') {
          block = { name: node.type.name, level: node.attrs.level, textAlign: node.attrs.textAlign ?? 'left' };
          break;
        }
      }
      const ts = e.getAttributes('textStyle');
      return {
        canUndo: e.can().undo(),
        canRedo: e.can().redo(),
        style: block.name === 'heading' ? `h${block.level}` : 'p',
        align: block.textAlign ?? 'left',
        size: parseFloat(String(ts.fontSize ?? '')) || 0,
        color: (ts.color as string | undefined) ?? undefined,
        highlight: (ts.backgroundColor as string | undefined) ?? undefined,
        bold: e.isActive('bold'),
        italic: e.isActive('italic'),
        underline: e.isActive('underline'),
        strike: e.isActive('strike'),
        link: e.isActive('link'),
        bullet: e.isActive('bulletList'),
        ordered: e.isActive('orderedList'),
        task: e.isActive('taskList'),
        empty: e.state.selection.empty,
      };
    },
  });
  if (!s) return null;
  const chain = () => editor.chain().focus();
  const off = disabled;
  const shownSize = s.size || 16;
  const stepSize = (dir: 1 | -1) => {
    const next = dir > 0 ? SIZES.find((x) => x > shownSize) ?? 96 : [...SIZES].reverse().find((x) => x < shownSize) ?? 6;
    chain().setFontSize(`${next}px`).run();
  };

  return (
    <div className="doc-toolbar" role="toolbar" aria-label="Formatting">
      <Tool label="Undo" keys="Mod+Z" disabled={off || !s.canUndo} onClick={() => chain().undo().run()}>
        <Undo2 size={14} />
      </Tool>
      <Tool label="Redo" keys="Mod+Y" disabled={off || !s.canRedo} onClick={() => chain().redo().run()}>
        <Redo2 size={14} />
      </Tool>
      <Tool label="Print" keys="Mod+P" onClick={onPrint}>
        <Printer size={14} />
      </Tool>
      <span className="doc-tool-sep" />
      <select
        className="doc-tool-select"
        aria-label="Paragraph style"
        value={s.style}
        disabled={off}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'p') chain().setParagraph().run();
          else chain().setHeading({ level: Number(v.slice(1)) as 1 | 2 | 3 }).run();
        }}
      >
        {STYLES.map((st) => (
          <option key={st.value} value={st.value}>
            {st.label}
          </option>
        ))}
      </select>
      <span className="doc-tool-sep" />
      <Tool label="Smaller text" keys="Mod+Shift+," disabled={off} onClick={() => stepSize(-1)}>
        <Minus size={12} />
      </Tool>
      <input
        className="doc-tool-size"
        aria-label="Text size"
        inputMode="numeric"
        disabled={off}
        key={shownSize}
        defaultValue={String(Math.round(shownSize))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const v = Math.round(Number((e.target as HTMLInputElement).value));
            if (v >= 6 && v <= 200) chain().setFontSize(`${v}px`).run();
          }
        }}
        onBlur={(e) => {
          const v = Math.round(Number(e.target.value));
          if (v >= 6 && v <= 200 && v !== Math.round(shownSize)) editor.chain().setFontSize(`${v}px`).run();
        }}
      />
      <Tool label="Larger text" keys="Mod+Shift+." disabled={off} onClick={() => stepSize(1)}>
        <Plus size={12} />
      </Tool>
      <span className="doc-tool-sep" />
      <Tool label="Bold" keys="Mod+B" on={s.bold} disabled={off} onClick={() => chain().toggleBold().run()}>
        <Bold size={14} />
      </Tool>
      <Tool label="Italic" keys="Mod+I" on={s.italic} disabled={off} onClick={() => chain().toggleItalic().run()}>
        <Italic size={14} />
      </Tool>
      <Tool label="Underline" keys="Mod+U" on={s.underline} disabled={off} onClick={() => chain().toggleUnderline().run()}>
        <Underline size={14} />
      </Tool>
      <Tool label="Strikethrough" keys="Mod+Shift+S" on={s.strike} disabled={off} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough size={14} />
      </Tool>
      <Colours label="Text colour" icon={<Baseline size={14} />} current={s.color} colours={TEXT_COLOURS} noneLabel="Automatic" disabled={off} onPick={(v) => (v ? chain().setColor(v).run() : chain().unsetColor().run())} />
      <Colours label="Highlight" icon={<Highlighter size={14} />} current={s.highlight} colours={HIGHLIGHTS} noneLabel="None" disabled={off} onPick={(v) => (v ? chain().setBackgroundColor(v).run() : chain().unsetBackgroundColor().run())} />
      <span className="doc-tool-sep" />
      <Tool label="Link" keys="Mod+K" on={s.link} disabled={off} onClick={onLink}>
        <Link2 size={14} />
      </Tool>
      <Tool label="Comment" keys="Mod+Alt+M" disabled={s.empty} onClick={onComment}>
        <MessageSquarePlus size={14} />
      </Tool>
      <Tool label="Picture" disabled={off} onClick={onImage}>
        <ImageIcon size={14} />
      </Tool>
      <span className="doc-tool-sep" />
      <Tool label="Align left" keys="Mod+Shift+L" on={s.align === 'left'} disabled={off} onClick={() => chain().setTextAlign('left').run()}>
        <AlignLeft size={14} />
      </Tool>
      <Tool label="Centre" keys="Mod+Shift+E" on={s.align === 'center'} disabled={off} onClick={() => chain().setTextAlign('center').run()}>
        <AlignCenter size={14} />
      </Tool>
      <Tool label="Align right" keys="Mod+Shift+R" on={s.align === 'right'} disabled={off} onClick={() => chain().setTextAlign('right').run()}>
        <AlignRight size={14} />
      </Tool>
      <Tool label="Justify" keys="Mod+Shift+J" on={s.align === 'justify'} disabled={off} onClick={() => chain().setTextAlign('justify').run()}>
        <AlignJustify size={14} />
      </Tool>
      <span className="doc-tool-sep" />
      <Tool label="Bulleted list" keys="Mod+Shift+8" on={s.bullet} disabled={off} onClick={() => chain().toggleBulletList().run()}>
        <List size={14} />
      </Tool>
      <Tool label="Numbered list" keys="Mod+Shift+7" on={s.ordered} disabled={off} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered size={14} />
      </Tool>
      <Tool label="Checklist" keys="Mod+Shift+9" on={s.task} disabled={off} onClick={() => chain().toggleTaskList().run()}>
        <CheckSquare size={14} />
      </Tool>
      <Tool label="Decrease indent" keys="Mod+[" disabled={off} onClick={() => chain().changeIndent(-1).run()}>
        <Outdent size={14} />
      </Tool>
      <Tool label="Increase indent" keys="Mod+]" disabled={off} onClick={() => chain().changeIndent(1).run()}>
        <Indent size={14} />
      </Tool>
      <span className="doc-tool-sep" />
      <Tool label="Clear formatting" keys="Mod+\" disabled={off} onClick={() => chain().unsetAllMarks().clearNodes().run()}>
        <Eraser size={14} />
      </Tool>
    </div>
  );
}
