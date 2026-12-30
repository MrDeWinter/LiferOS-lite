import { useSyncExternalStore } from 'react';
import { academyPerson, isAcademyOnline, onAcademyProgressChange, progressPart, registerProgressPart, saveProgressPart } from '../academyProgress';
import { NEW_GAMES, cleanGames, fitted, newer, type GamesData } from './data';
import { stableJson } from '../jsonText';

/**
 * The person's games in this window: online beside their Academy progress (ws_progress, `games`, followed live and
 * merged newest-first with other windows and devices), or in this browser per person (other windows follow through
 * `storage` events). Every change is saved at once.
 */

const PART = 'games';
const keyFor = (personId: string) => `liferos.games.v1.${personId}`;

registerProgressPart(PART, (mine, theirs) => newer(cleanGames(mine), cleanGames(theirs)));

interface State {
  personId: string;
  online: boolean;
  data: GamesData;
}

let state: State = { personId: '', online: false, data: NEW_GAMES };
const listeners = new Set<() => void>();

function set(next: State) {
  state = next;
  for (const l of listeners) l();
}

function readLocal(personId: string): GamesData {
  try {
    const raw = localStorage.getItem(keyFor(personId));
    return raw ? cleanGames(JSON.parse(raw)) : NEW_GAMES;
  } catch {
    return NEW_GAMES;
  }
}

/** This browser's games for a profile, as saved (moving the Workspace online brings them along). */
export function localGames(personId: string): GamesData | null {
  try {
    const raw = localStorage.getItem(keyFor(personId));
    return raw ? cleanGames(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Reads the games again from where they live (the person or the place may have changed). */
function reload() {
  const personId = academyPerson();
  const online = isAcademyOnline();
  const part = online ? progressPart(PART) : undefined;
  const data = online ? (part === undefined ? NEW_GAMES : cleanGames(part)) : readLocal(personId);
  if (state.personId === personId && state.online === online && stableJson(state.data) === stableJson(data)) return;
  set({ personId, online, data });
}

let started = false;
function start() {
  if (started) return;
  started = true;
  reload();
  onAcademyProgressChange(reload);
  window.addEventListener('storage', (e) => {
    if (!state.online && e.key === keyFor(state.personId)) reload();
  });
}

const subscribe = (listener: () => void) => {
  start();
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Every change to the person's games in this window (from here, another window or another device). */
export const onGamesChange = (listener: () => void) => subscribe(listener);

export function gamesData(): GamesData {
  start();
  reload();
  return state.data;
}

export function useGames(): GamesData {
  return useSyncExternalStore(subscribe, () => (start(), state.data), () => state.data);
}

/** Changes the games and saves them at once (newest copy wins between windows and devices). */
export function changeGames(change: (data: GamesData) => GamesData): GamesData {
  const before = gamesData();
  const after = change(before);
  if (after === before) return before;
  const next = fitted({ ...after, updatedAt: new Date().toISOString() });
  set({ ...state, data: next });
  if (state.online) saveProgressPart(PART, next);
  else {
    try {
      localStorage.setItem(keyFor(state.personId), JSON.stringify(next));
    } catch {
      // Kept for this visit only.
    }
  }
  return next;
}
