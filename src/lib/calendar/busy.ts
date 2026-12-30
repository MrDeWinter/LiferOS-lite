import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersonId } from '../../types';
import type { CalEvent } from './types';
import { occurrencesBetween } from './recur';
import { calendarPrefsOf, type WorkingHours } from './prefs';
import { localEventsOf } from './store';

/**
 * When LiferOS people are busy, for "Find a time": only busy blocks, never what they are. Online it's the database's
 * `cal_busy`, which answers start, end and how busy for the people asked about who share it (on unless they switched
 * it off), and nothing else; on this computer, the other profiles' calendars in this browser, read the same way.
 */

export interface BusyBlock {
  personId: PersonId;
  start: Date;
  end: Date;
  /** Tentative and away show differently from busy. */
  showAs: 'busy' | 'tentative' | 'away';
}

interface BusyRow {
  person_id: string;
  starts_at: string;
  ends_at: string;
  show_as: string;
  all_day: boolean;
  start_text: string;
  end_text: string;
  rrule: string | null;
  exdates: string[] | null;
  time_zone: string | null;
}

/** A busy row as an event with nothing in it but its times (so repeats are expanded the same way). */
function asEvent(r: BusyRow): CalEvent {
  return {
    id: `busy-${r.person_id}-${r.starts_at}-${Math.random().toString(36).slice(2, 6)}`,
    calendarId: '',
    ownerId: r.person_id,
    uid: '',
    sequence: 0,
    title: '',
    start: r.start_text,
    end: r.end_text,
    allDay: r.all_day,
    timeZone: r.time_zone ?? '',
    rrule: r.rrule ?? undefined,
    exdates: r.exdates ?? undefined,
    attendees: [],
    isOrganizer: true,
    showAs: (r.show_as as CalEvent['showAs']) ?? 'busy',
    reminders: [],
    status: 'confirmed',
    createdAt: '',
    updatedAt: '',
  };
}

export async function busyOf(people: PersonId[], from: Date, to: Date, client: SupabaseClient | null): Promise<{ blocks: BusyBlock[]; notShared: PersonId[]; problem?: string }> {
  if (!people.length) return { blocks: [], notShared: [] };
  let events: CalEvent[] = [];
  let shared = new Set<PersonId>();
  if (client) {
    const { data, error } = await client.rpc('cal_busy', { people, from_at: from.toISOString(), to_at: to.toISOString() });
    if (error) return { blocks: [], notShared: [], problem: /cal_busy|does not exist|schema cache/i.test(error.message) ? 'Busy times need LiferOS’s latest online setup (Settings → Online setup).' : error.message };
    const rows = (data ?? []) as BusyRow[];
    events = rows.map(asEvent);
    shared = new Set(rows.map((r) => r.person_id));
    // Someone with no busy rows may share and be free, or not share: the answer says which (rows with no times).
  } else {
    for (const id of people) {
      if (!calendarPrefsOf(id).shareBusy) continue;
      shared.add(id);
      events.push(...(await localEventsOf(id).catch(() => [])).filter((e) => !e.deleted && e.showAs !== 'free'));
    }
  }
  const blocks: BusyBlock[] = occurrencesBetween(
    events.filter((e) => e.start),
    from,
    to,
  )
    .filter((o) => o.event.showAs !== 'free')
    .map((o) => ({ personId: o.event.ownerId, start: o.start, end: o.end, showAs: o.event.showAs as BusyBlock['showAs'] }));
  return { blocks, notShared: client ? [] : people.filter((p) => !shared.has(p)) };
}

const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * Free times of `minutes` within working hours, from `from` on (rounded up to the next half hour), the next `days`
 * days, where nobody in `busy` is busy. At most `limit`, earliest first.
 */
export function freeTimes(busy: { start: Date; end: Date }[], minutes: number, from: Date, hours: WorkingHours, days = 10, limit = 6): { start: Date; end: Date }[] {
  const out: { start: Date; end: Date }[] = [];
  const step = 30;
  const first = new Date(from);
  first.setSeconds(0, 0);
  first.setMinutes(Math.ceil(first.getMinutes() / step) * step);
  const sorted = [...busy].sort((a, b) => a.start.getTime() - b.start.getTime());
  for (let d = 0; d < days && out.length < limit; d += 1) {
    const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + d);
    if (!hours.days.includes(day.getDay())) continue;
    const open = new Date(day.getTime() + minutesOf(hours.start) * 60_000);
    const close = new Date(day.getTime() + minutesOf(hours.end) * 60_000);
    for (let at = new Date(Math.max(open.getTime(), first.getTime())); at.getTime() + minutes * 60_000 <= close.getTime() && out.length < limit; at = new Date(at.getTime() + step * 60_000)) {
      const end = new Date(at.getTime() + minutes * 60_000);
      if (sorted.some((b) => b.start < end && b.end > at)) continue;
      out.push({ start: at, end });
      // Spread the suggestions out: the next one at least two hours later.
      at = new Date(at.getTime() + 90 * 60_000);
    }
  }
  return out;
}
