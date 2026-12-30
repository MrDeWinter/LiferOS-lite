import type { KeyboardEvent } from 'react';

/**
 * The keyboard half of a click handler, for things that act on click but
 * can't be a <button> (table rows, cards, click-to-edit titles): Enter or
 * Space on the focused element clicks it, as on a button. Pair it with
 * tabIndex={0}, and role="button" where the element has no role of its own,
 * so it's in the Tab order and gets LiferOS's focus ring.
 */
export function clickOnEnter(e: KeyboardEvent<HTMLElement>) {
  if (e.target !== e.currentTarget || e.repeat) return;
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.currentTarget.click();
  }
}
