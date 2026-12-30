import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useCurrentEditor, useEditorState } from '@tiptap/react';
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover';
import { FontList } from './FontList';
import { fontFromFamily, fontStack, loadFont } from '../../lib/fonts';

/**
 * "Font" in the text toolbar: sets the font of just the selected words
 * (Tiptap's FontFamily mark). Page-wide fonts live in Format → Fonts.
 */
export const SelectionFontMenu: React.FC = () => {
  const { editor } = useCurrentEditor();
  const [open, setOpen] = useState(false);
  const family = useEditorState({
    editor,
    selector: (ctx) => (ctx.editor?.getAttributes('textStyle').fontFamily as string | undefined) ?? null,
  });
  if (!editor) return null;
  const current = fontFromFamily(family);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className="selection-font-btn"
            title="Font for the selected text"
            // Keep the text selection while the menu opens.
            onMouseDown={(e) => e.preventDefault()}
          />
        }
      >
        <span style={{ fontFamily: current ? fontStack(current.slug) : undefined }}>{current ? current.name : 'Font'}</span>
        <ChevronDown size={12} />
      </PopoverTrigger>
      <PopoverContent align="start" sideOffset={6} className="selection-font-pop">
        <FontList
          compact
          value={current?.slug ?? null}
          defaultLabel="Page font"
          onChange={(slug) => {
            const chain = editor.chain().focus();
            if (slug) {
              loadFont(slug);
              chain.setFontFamily(fontStack(slug)!).run();
            } else {
              chain.unsetFontFamily().run();
            }
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
};
