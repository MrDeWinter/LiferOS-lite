import React, { useEffect, useState } from 'react';
import { pictureRect, textureCss, bookFont } from '../../lib/worlds/book';
import { worldFileUrl } from '../../lib/worlds/store';
import * as W from '../../lib/worlds/writing';

/**
 * A story as a book you can turn: one jacket across the back, the spine and the front (its picture as
 * placed, or its colour and texture with the title and author lettered on), the spine as thick as the story's pages.
 * Drawn with CSS 3D; it turns a little towards you when pointed at, and stays still with Reduce Motion.
 */
export const Book3D: React.FC<{ story: W.Story; words: number; worldId: string; hue: number; width?: number; angle?: number }> = ({ story, words, worldId, hue, width = 120, angle = -28 }) => {
  const book = story.book ?? W.DEFAULT_BOOK;
  const jacket = story.jacket ?? W.DEFAULT_JACKET;
  const pages = W.pagesFor(words, book);
  const l = W.jacketLayout(book, jacket, pages);
  const k = width / l.front;
  const H = (l.height - l.wrap * 2) * k;
  const S = Math.max(6, l.spine * k);
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    let live = true;
    setUrl(null);
    if (!jacket.picture) return;
    void worldFileUrl(worldId, jacket.picture.fileId).then((u) => live && setUrl(u));
    setSize({ w: jacket.picture.width, h: jacket.picture.height });
    return () => {
      live = false;
    };
  }, [worldId, jacket.picture?.fileId]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = story.jacket ? jacket.color : `hsl(${hue} 34% 26%)`;
  const face = (offset: number): React.CSSProperties => {
    if (url && size) {
      const r = pictureRect(l.total, l.height, size.w, size.h, jacket);
      return { backgroundImage: `url(${url})`, backgroundSize: `${r.w * k}px ${r.h * k}px`, backgroundPosition: `${(r.x - offset) * k}px ${(r.y - l.wrap) * k}px`, backgroundRepeat: 'no-repeat', backgroundColor: color };
    }
    return { backgroundColor: color, backgroundImage: textureCss(jacket.texture) };
  };
  const font = bookFont(story).stack;
  const lettering = jacket.lettering && !jacket.picture;
  return (
    <span className="book3d" style={{ width: width + S, height: H, ['--book-w' as string]: `${width}px`, ['--book-h' as string]: `${H}px`, ['--book-s' as string]: `${S}px`, ['--book-turn' as string]: `${angle}deg` }} aria-hidden="true">
      <span className="book3d__body">
        <span className="book3d__face book3d__front" style={face(l.wrap + l.front + l.spine)} data-kind={jacket.kind}>
          {lettering && (
            <span className="book3d__lettering" style={{ fontFamily: font }}>
              <span className="book3d__title" style={{ fontSize: Math.max(9, width / 8.5) }}>{story.name}</span>
              {book.author && <span className="book3d__author" style={{ fontSize: Math.max(6, width / 18) }}>{book.author}</span>}
            </span>
          )}
          {!jacket.picture && !story.jacket && story.cover && <img src={story.cover} alt="" className="book3d__coverimg" />}
        </span>
        <span className="book3d__face book3d__spine" style={face(l.wrap + l.front)}>
          {jacket.lettering && S >= 10 && (
            <span className="book3d__spinetext" style={{ fontFamily: font, fontSize: Math.max(6, Math.min(S * 0.55, width / 14)) }}>
              {story.name}
              {book.author ? ` · ${book.author}` : ''}
            </span>
          )}
        </span>
        <span className="book3d__face book3d__back" style={face(l.wrap)} />
        <span className="book3d__pages" />
        <span className="book3d__top" />
      </span>
    </span>
  );
};
