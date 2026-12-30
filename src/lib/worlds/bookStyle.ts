import { Extension } from '@tiptap/core';
import { BOOK_STYLES } from './writing';

/**
 * A passage set apart in a book: a paragraph kept as a letter, a text message, an email, verse or centred,
 * written `data-book="…"` on it. The chapter's editor shows it, and the book's PDF, EPUB and Word give it its own
 * look (in Word, its own paragraph style, so a typesetting app maps it).
 */
export const BookStyle = Extension.create({
  name: 'bookStyle',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          bookStyle: {
            default: null,
            parseHTML: (el) => {
              const v = el.getAttribute('data-book');
              return v && (BOOK_STYLES as readonly string[]).includes(v) ? v : null;
            },
            renderHTML: (attrs) => (attrs.bookStyle ? { 'data-book': attrs.bookStyle } : {}),
          },
        },
      },
    ];
  },
});
