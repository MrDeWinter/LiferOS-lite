import React, { useMemo, useState } from 'react';
import { EditorContent, useEditor, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import { Bold, Italic, Link2, List, ListOrdered, Quote, Underline } from 'lucide-react';
import { EmojiButton } from '../emoji/EmojiPicker';

/** The editor for writing an email (and an email template): text with what an email needs, nothing more. */
export function useMailEditor(placeholder = 'Write your email…', label = 'Email text') {
  return useEditor({
    extensions: [StarterKit.configure({ heading: false, codeBlock: false, horizontalRule: false, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }), Placeholder.configure({ placeholder })],
    content: '<p></p>',
    shouldRerenderOnTransaction: true,
    editorProps: { attributes: { class: 'mail-editor__content', 'aria-label': label } },
  });
}

/** Bold, italic, lists, quotes, links and emoji; `extra` goes at the toolbar's end (e.g. templates). */
const Toolbar: React.FC<{ editor: Editor; extra?: React.ReactNode }> = ({ editor, extra }) => {
  const [linking, setLinking] = useState(false);
  const [href, setHref] = useState('');
  // The text itself, where the cursor goes back to when the emoji close (looked up then: the editor may not be in the page yet when the toolbar first draws).
  const text = useMemo(
    () => ({
      get current(): HTMLElement | null {
        try {
          return editor.view.dom;
        } catch {
          return null;
        }
      },
    }),
    [editor],
  );
  const button = (label: string, icon: React.ReactNode, active: boolean, run: () => void) => (
    <button type="button" className="mail-editor__button" aria-label={label} title={label} aria-pressed={active} data-active={active ? '' : undefined} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {icon}
    </button>
  );
  const applyLink = () => {
    const url = href.trim();
    if (!url) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: /^(https?:|mailto:)/i.test(url) ? url : `https://${url}` }).run();
    setLinking(false);
    setHref('');
  };
  return (
    <div className="mail-editor__toolbar" role="toolbar" aria-label="Formatting">
      {button('Bold', <Bold size={14} />, editor.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
      {button('Italic', <Italic size={14} />, editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
      {button('Underline', <Underline size={14} />, editor.isActive('underline'), () => editor.chain().focus().toggleUnderline().run())}
      {button('Bulleted list', <List size={14} />, editor.isActive('bulletList'), () => editor.chain().focus().toggleBulletList().run())}
      {button('Numbered list', <ListOrdered size={14} />, editor.isActive('orderedList'), () => editor.chain().focus().toggleOrderedList().run())}
      {button('Quote', <Quote size={14} />, editor.isActive('blockquote'), () => editor.chain().focus().toggleBlockquote().run())}
      {button('Link', <Link2 size={14} />, editor.isActive('link'), () => {
        setHref(editor.getAttributes('link').href ?? '');
        setLinking((v) => !v);
      })}
      <EmojiButton className="mail-editor__button" side="bottom" returnFocus={text} onPick={(emoji) => editor.chain().insertContent(emoji).run()} />
      {linking && (
        <span className="mail-editor__link">
          <input
            autoFocus
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                applyLink();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setLinking(false);
              }
            }}
            placeholder="https://… (empty removes the link)"
            aria-label="Link address"
          />
          <button type="button" className="btn-modern-secondary" onClick={applyLink}>
            Set link
          </button>
        </span>
      )}
      {extra && (
        <>
          <span className="mail-editor__spacer" />
          {extra}
        </>
      )}
    </div>
  );
};

export const MailEditorView: React.FC<{ editor: Editor | null; extra?: React.ReactNode; className?: string }> = ({ editor, extra, className }) => (
  <div className={`mail-editor${className ? ` ${className}` : ''}`}>
    {editor && <Toolbar editor={editor} extra={extra} />}
    <EditorContent editor={editor} />
  </div>
);
