import type { CalEvent } from './types';
import { occurrencesBetween } from './recur';

/**
 * Reminders before the person's events, worked out once for wherever they ring: a system notification in an open
 * LiferOS (CalendarEverywhere), and an alarm on the phone, which rings with nothing of LiferOS open (CompanionHost,
 * CalendarAlarms.kt). A reminder's key is its event's occurrence and how long before, so each rings once.
 */
export interface Reminder {
  key: string;
  /** When it rings (ms). */
  at: number;
  title: string;
  text: string;
}

const whenWords = (allDay: boolean, minutes: number) =>
  allDay ? 'Today' : minutes === 0 ? 'Now' : `In ${minutes >= 60 ? `${Math.round(minutes / 60)} hour${minutes >= 120 ? 's' : ''}` : `${minutes} minutes`}`;

/** The reminders that ring between `from` and `to` (events the person declined have none). */
export function remindersBetween(events: readonly CalEvent[], from: Date, to: Date): Reminder[] {
  // An occurrence starting up to a day after `to` can still remind within it.
  const out: Reminder[] = [];
  for (const o of occurrencesBetween([...events], new Date(from.getTime()), new Date(to.getTime() + 24 * 3_600_000))) {
    if (o.event.myStatus === 'declined') continue;
    for (const minutes of o.event.reminders) {
      const at = o.start.getTime() - minutes * 60_000;
      if (at < from.getTime() || at > to.getTime()) continue;
      out.push({
        key: `${o.key}|${minutes}`,
        at,
        title: o.event.title || 'An event',
        text: `${whenWords(o.event.allDay, minutes)}${o.event.location ? ` · ${o.event.location}` : ''}${o.event.online ? ' · online' : ''}`,
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
