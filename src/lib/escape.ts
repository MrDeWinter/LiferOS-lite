import { useEffect, useRef } from 'react';

/** Dialogs open now, oldest first: Escape closes only the newest. */
const open: { close: () => void }[] = [];

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

function onKey(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || !open.length) return;
  // A text field keeps Escape for itself (the board's inline edits cancel
  // with it), and a confirmation asked from the dialog answers it first.
  if (typing(e.target) || document.querySelector('.confirm-dialog')) return;
  e.preventDefault();
  open[open.length - 1].close();
}

/**
 * Escape closes this dialog, as LiferOS's sheets and palette do, for dialogs
 * drawn by hand rather than with ui/dialog. Pass `enabled` for one that stays
 * mounted while closed.
 */
export function useEscapeToClose(onClose: () => void, enabled = true) {
  const entry = useRef({ close: onClose });
  entry.current.close = onClose;
  useEffect(() => {
    if (!enabled) return;
    const me = entry.current;
    open.push(me);
    if (open.length === 1) window.addEventListener('keydown', onKey);
    return () => {
      open.splice(open.indexOf(me), 1);
      if (!open.length) window.removeEventListener('keydown', onKey);
    };
  }, [enabled]);
}
