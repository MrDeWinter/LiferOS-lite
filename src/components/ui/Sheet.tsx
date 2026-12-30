import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { gsap, EASE, prefersReducedMotion, useAnimatedPresence } from '../../lib/motion';
import './overlays.css';

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: React.ReactNode;
  width?: number;
  height?: number | string;
  children: React.ReactNode;
  /** Optional content on the left of the header row (e.g. a back button). */
  headerExtra?: React.ReactNode;
  /** Extra classes on the sheet (e.g. a wing's own look). */
  className?: string;
}

/**
 * A HIG sheet: a window-level dialog that dims the page, rises into place and
 * closes with Esc, the ✕ or a click outside. Focus moves into it on open and
 * back to where it was on close.
 */
export const Sheet: React.FC<SheetProps> = ({ open, onClose, title, subtitle, width = 720, height, children, headerExtra, className }) => {
  const { mounted, ref } = useAnimatedPresence<HTMLDivElement>(open, { origin: 'center', from: { y: 12, scale: 0.98 } });
  const scrimRef = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    if (!scrimRef.current) return;
    gsap.to(scrimRef.current, { autoAlpha: open ? 1 : 0, duration: prefersReducedMotion() ? 0.1 : 0.22, ease: EASE.out });
  }, [open, mounted]);

  useEffect(() => {
    if (!open) return;
    returnFocus.current = document.activeElement as HTMLElement | null;
    const t = window.setTimeout(() => ref.current?.querySelector<HTMLElement>('[data-autofocus], input, button')?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
      returnFocus.current?.focus?.();
    };
  }, [open, onClose, ref]);

  if (!mounted) return null;
  return createPortal(
    <div className="sheet-root">
      <div ref={scrimRef} className="sheet-scrim" style={{ opacity: 0 }} onClick={onClose} />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`sheet glass-thick${className ? ` ${className}` : ''}`}
        style={{ width: `min(${width}px, calc(100vw - 32px))`, height: height ?? undefined }}
      >
        <header className="sheet__header">
          {headerExtra}
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="t-title3">{title}</h2>
            {subtitle && <div className="t-footnote" style={{ marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close" title="Close (Esc)">
            <X size={16} />
          </button>
        </header>
        <div className="sheet__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
};
