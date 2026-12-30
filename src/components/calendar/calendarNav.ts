import { openWorkspacePage } from '../../lib/settings';

/**
 * Opening the calendar from elsewhere in LiferOS (an invitation in Mail, a CRM timeline, the Temple): the Workspace's
 * Calendar page, at an event (opened) or a day.
 */
const EVENT = 'liferos:calendar-at';
let pending: { eventId?: string; day?: string } | null = null;

export function openCalendarAt(eventId?: string, day?: string): void {
  pending = { eventId, day };
  openWorkspacePage('calendar');
  window.dispatchEvent(new CustomEvent(EVENT, { detail: pending }));
}

/** What the calendar was asked to open at, once (the calendar takes it when it opens). */
export function takeCalendarTarget(): { eventId?: string; day?: string } | null {
  const p = pending;
  pending = null;
  return p;
}

export function onCalendarTarget(listener: (target: { eventId?: string; day?: string }) => void): () => void {
  const handler = (e: Event) => {
    pending = null;
    listener((e as CustomEvent<{ eventId?: string; day?: string }>).detail);
  };
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
}
