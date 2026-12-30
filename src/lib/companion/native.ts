/**
 * The bridge LiferCompanion gives its own LiferOS (OnlineRunner.kt adds LiferCompanionNative before the page loads),
 * on its own so that stores can ask "am I inside the phone?" without importing the rest of the companion's code.
 */

export interface CompanionNative {
  /** What the page is: { state: 'loading' | 'signed-out' | 'unconfigured' | 'ready', person?: { id, name } }. */
  state(json: string): void;
  /** One answer: the question's id and the outcome (answers.ts' CompanionOutcome) as JSON. */
  answered(id: string, json: string): void;
  /** What's new (chat, requests), as the computer's relay would hand the phone: shown as notifications. */
  notes?(json: string): void;
}

export function companionNative(): CompanionNative | null {
  if (typeof window === 'undefined') return null;
  const native = (window as unknown as { LiferCompanionNative?: CompanionNative }).LiferCompanionNative;
  return native && typeof native.answered === 'function' ? native : null;
}

/** This page is LiferCompanion's own LiferOS, inside the phone. */
export const isCompanionHost = () => companionNative() !== null;

/**
 * How often lists check for what live changes missed. Every 30 s on a screen someone looks at; inside the phone,
 * where the page is never on screen but counts as visible and stays open while the computer is off, every 5 minutes
 * (live changes still arrive at once), so it doesn't wake the phone's radio twice a minute.
 */
export const resyncEvery = (onScreen: number) => (isCompanionHost() ? 5 * 60_000 : onScreen);
