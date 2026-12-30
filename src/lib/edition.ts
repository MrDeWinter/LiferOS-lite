import type { WingTab } from '../types';

/**
 * Which LiferOS this is. The website (Netlify, built with `--mode web`) has everything that runs without a
 * computer of yours, behind the online sign-in; the desktop app (and `npm run dev`) has all of it, including what
 * needs this computer: The Business, Automation, Odin, WhatsApp, phones and focus sessions.
 */
export const isWebEdition = import.meta.env.MODE === 'web';

/** Wings that live on the person's computer: on the website they say so and offer the desktop app. */
export const DESKTOP_WINGS: readonly WingTab[] = ['intelligence', 'automation', 'company'];

export const needsDesktop = (tab: WingTab) => isWebEdition && DESKTOP_WINGS.includes(tab);

/** Where the Download page is (the address LiferOS opens it from). */
export const DOWNLOAD_HASH = '#download';
export const OPEN_DOWNLOAD_EVENT = 'liferos:open-download';

/** Opens the Download page: the desktop app and LiferCompanion. */
export function openDownload() {
  window.dispatchEvent(new Event(OPEN_DOWNLOAD_EVENT));
}

/**
 * The public repository the desktop app and LiferCompanion are released from (owner/name on GitHub), set at build
 * time; until there's one, the Download page says the first release is on its way.
 */
export const RELEASES_REPO = (import.meta.env.VITE_LIFEROS_RELEASES as string | undefined)?.trim() || '';
