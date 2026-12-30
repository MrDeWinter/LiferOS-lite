import { openAcademyView } from '../academyView';

/**
 * Which game the Academy's Games show (the Boss Raid or the Foot Race), kept in this browser. Other
 * places open the Games on a tab (an invitation to a game together opens its tab).
 */

export type GamesTab = 'raid' | 'race';

const KEY = 'liferos.games.tab';
const EVENT = 'liferos:games-tab';

export function readGamesTab(): GamesTab {
  try {
    return localStorage.getItem(KEY) === 'race' ? 'race' : 'raid';
  } catch {
    return 'raid';
  }
}

export function saveGamesTab(tab: GamesTab): void {
  try {
    localStorage.setItem(KEY, tab);
  } catch {
    // Kept for this visit only.
  }
}

/** Opens the Academy's Games on a tab, from anywhere. */
export function openGamesTab(tab: GamesTab): void {
  saveGamesTab(tab);
  window.dispatchEvent(new CustomEvent<GamesTab>(EVENT, { detail: tab }));
  openAcademyView('games');
}

export function onGamesTabRequest(listener: (tab: GamesTab) => void): () => void {
  const handler = (e: Event) => listener((e as CustomEvent<GamesTab>).detail);
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
