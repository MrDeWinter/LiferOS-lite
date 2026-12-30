import { PERSON_COLORS, type Person } from '../people';
import type { Everyone } from './chat';
import { companionNative } from './native';

export { companionNative, isCompanionHost } from './native';
import { isCompanionHost } from './native';

/**
 * LiferOS run by LiferCompanion itself (OnlineRunner.kt): the phone keeps the LiferOS website open in a hidden view,
 * signed in to the person's online account, and asks it what it would ask the person's LiferOS window on the computer
 * when the computer can't be reached. The phone gives the page a bridge (LiferCompanionNative); the page tells it
 * whether it's signed in, and answers its questions (window.__liferosCompanion.ask) with the same steps as the
 * computer's window (answers.ts).
 */

/**
 * Notes for the phone (what's new in chat, an agent's request): in LiferCompanion's own LiferOS they go straight to
 * the app; answers whether they did (elsewhere they go through LiferOS's relay on the computer).
 */
export function tellPhoneHere(notes: unknown[]): boolean {
  const native = companionNative();
  if (!native?.notes) return false;
  try {
    if (notes.length) native.notes(JSON.stringify(notes));
  } catch {
    // the phone has gone
  }
  return true;
}

let lastReady: { id: string; name: string } | null = null;
let keys = '';

export function reportCompanionState(state: 'loading' | 'signed-out' | 'unconfigured' | 'ready', person?: { id: string; name: string }) {
  lastReady = state === 'ready' && person ? person : null;
  try {
    companionNative()?.state(JSON.stringify({ state, ...(person ? { person } : {}), ...(state === 'ready' && keys ? { keys } : {}) }));
  } catch {
    // the phone has gone
  }
}

/**
 * How the person's keys in their account are on this phone (lib/vault: 'locked' asks LiferCompanion to offer "Open
 * your keys"), sent with the ready state. Never a key.
 */
export function reportCompanionKeys(status: string) {
  keys = status;
  if (lastReady) reportCompanionState('ready', lastReady);
}

/** Everyone's names and colours, as the phone draws people (avatars in chat, the CRM). */
export function everyoneFrom(people: Person[]): Everyone {
  return Object.fromEntries(
    people.map((p) => {
      const colors = PERSON_COLORS.find((c) => c.value === p.color) ?? PERSON_COLORS[0];
      return [p.id, { name: p.name, avatar: p.avatar, color: colors.p1, colorDark: colors.p2, ...(p.picture ? { picture: p.picture } : {}) }];
    }),
  );
}

/** Said when the phone asks something this LiferOS is too old to know: which LiferOS that is (the website's, or the computer's). */
export const olderHere = () => (isCompanionHost() ? 'The website’s LiferOS is older than LiferCompanion and doesn’t know that yet: it needs updating.' : 'This LiferOS doesn’t know that yet. Update LiferOS on your computer.');
