import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import './office.css';

/**
 * A name in the Pages sidebar that's cut short shows whole while the pointer rests on its row (or the row has the
 * keyboard's focus), the way Finder shows a long file name: a pill over the cut name, in the same type, running
 * past the sidebar. It ignores the pointer, so a click still lands on the row beneath. The rows can't wrap
 * instead: the tree's branch lines are drawn for rows of one height.
 */
export function FullName({ text, className, style, onDoubleClick }: { text: string; className?: string; style?: React.CSSProperties; onDoubleClick?: React.MouseEventHandler<HTMLSpanElement> }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const [shown, setShown] = useState<null | { left: number; top: number; height: number; maxWidth: number; font: React.CSSProperties }>(null);

  useEffect(() => {
    const el = ref.current;
    const row = el?.closest<HTMLElement>('.branched-menu__item, .branched-menu__head') ?? el?.parentElement;
    if (!el || !row) return;
    let timer: number | undefined;
    const hide = () => {
      window.clearTimeout(timer);
      setShown(null);
    };
    const show = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        // Only a name that's cut short.
        if (!el.isConnected || el.scrollWidth <= el.clientWidth + 1) return;
        const rect = el.getBoundingClientRect();
        const css = getComputedStyle(el);
        setShown({
          left: rect.left,
          top: rect.top,
          height: rect.height,
          maxWidth: Math.max(160, Math.min(520, window.innerWidth - rect.left - 16)),
          font: { fontSize: css.fontSize, fontWeight: css.fontWeight as React.CSSProperties['fontWeight'], fontFamily: css.fontFamily, letterSpacing: css.letterSpacing, color: css.color },
        });
      }, 380);
    };
    const onFocus = () => {
      if (row.matches(':focus-visible')) show();
    };
    row.addEventListener('pointerenter', show);
    row.addEventListener('pointerleave', hide);
    row.addEventListener('pointerdown', hide);
    row.addEventListener('dragstart', hide);
    row.addEventListener('focus', onFocus);
    row.addEventListener('blur', hide);
    // Only a scroll that moves the row (the sidebar, the window), not one elsewhere on the page.
    const onScroll = (e: Event) => {
      if (e.target === document || (e.target instanceof Node && e.target.contains(row))) hide();
    };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('blur', hide);
    return () => {
      window.clearTimeout(timer);
      row.removeEventListener('pointerenter', show);
      row.removeEventListener('pointerleave', hide);
      row.removeEventListener('pointerdown', hide);
      row.removeEventListener('dragstart', hide);
      row.removeEventListener('focus', onFocus);
      row.removeEventListener('blur', hide);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('blur', hide);
    };
  }, []);

  // The name changed while it showed (renamed elsewhere): show it again on the next rest.
  useEffect(() => setShown(null), [text]);

  return (
    <>
      <span ref={ref} className={className} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...style }} onDoubleClick={onDoubleClick}>
        {text}
      </span>
      {shown &&
        createPortal(
          <span
            className="full-name-reveal menu-surface"
            aria-hidden="true"
            style={{ left: shown.left - 7, top: shown.top - 3, minHeight: shown.height + 6, maxWidth: shown.maxWidth, ...shown.font }}
          >
            {text}
          </span>,
          document.body,
        )}
    </>
  );
}
