import { openWing } from './settings';

/**
 * Which view the Academy shows: its games, its flashcards, or Learning (the person's learning, reading and focus;
 * it took the coding puzzles' place on 2026-12-10). Remembered in this browser; other wings can open it on a view
 * (the Temple's Today strip opens the flashcards).
 */

export type AcademyView = 'cards' | 'games' | 'learning';

const KEY = 'liferos.academy.view';
const EVENT = 'liferos:academy-view';
let requested: AcademyView | null = null;

export function savedAcademyView(): AcademyView {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'cards' || saved === 'learning' ? saved : 'games';
  } catch {
    return 'games';
  }
}

export function saveAcademyView(view: AcademyView): void {
  try {
    localStorage.setItem(KEY, view);
  } catch {
    // Remembered for this visit only.
  }
}

/** Opens the Academy on a view (it may not be on screen yet: it takes the request when it opens). */
export function openAcademyView(view: AcademyView): void {
  requested = view;
  saveAcademyView(view);
  window.dispatchEvent(new CustomEvent<AcademyView>(EVENT, { detail: view }));
  openWing('academy');
}

/** The view asked for before the Academy opened, once. */
export function takeRequestedView(): AcademyView | null {
  const view = requested;
  requested = null;
  return view;
}

export function onAcademyViewRequest(listener: (view: AcademyView) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<AcademyView>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
