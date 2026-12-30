import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PersonId } from '../../types';
import { personStore } from '../mail/localStore';

/**
 * How the person's calendar behaves, following them to every device like Mail's settings (`liferos_prefs`, kind
 * 'calendar'): whether other LiferOS people see when they're busy (only that, never what), their working hours,
 * what a new event starts as, and how the calendar opens.
 */

export interface WorkingHours {
  /** Days of the week (0 Sunday … 6 Saturday). */
  days: number[];
  /** HH:mm. */
  start: string;
  end: string;
}

export interface CalendarPrefs {
  /** Other LiferOS people see when you're busy (only busy blocks, never titles or places). On unless switched off. */
  shareBusy: boolean;
  workingHours: WorkingHours;
  /** Minutes. */
  defaultDuration: number;
  defaultReminder: number;
  view: 'day' | 'workweek' | 'week' | 'month' | 'agenda';
  /** The mailbox invitations go from (the first one when unset). */
  mailboxId?: string;
  /** Meetings online use Google Meet by default (when Google is connected). */
  meetByDefault: boolean;
  updatedAt: string;
}

export const DEFAULT_CALENDAR_PREFS: CalendarPrefs = {
  shareBusy: true,
  workingHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' },
  defaultDuration: 30,
  defaultReminder: 15,
  view: 'week',
  meetByDefault: true,
  updatedAt: '',
};

const store = personStore<CalendarPrefs>('liferos.calendar.prefs.v1', DEFAULT_CALENDAR_PREFS, (raw) => ({ ...DEFAULT_CALENDAR_PREFS, ...raw, workingHours: { ...DEFAULT_CALENDAR_PREFS.workingHours, ...(raw.workingHours ?? {}) } }));

export const calendarPrefsOf = (personId: PersonId) => store.read(personId);
export const useCalendarPrefs = (personId: PersonId) => store.use(personId);

let online: { client: SupabaseClient; personId: PersonId } | null = null;
let timer: number | null = null;

export function changeCalendarPrefs(personId: PersonId, patch: Partial<CalendarPrefs>): CalendarPrefs {
  const next = store.update(personId, (p) => ({ ...p, ...patch, updatedAt: new Date().toISOString() }));
  if (online?.personId === personId) {
    if (timer !== null) window.clearTimeout(timer);
    const { client } = online;
    timer = window.setTimeout(() => {
      timer = null;
      void client.from('liferos_prefs').upsert({ person_id: personId, kind: 'calendar', data: store.read(personId) }, { onConflict: 'person_id,kind' });
    }, 1000);
  }
  return next;
}

/** Online: the calendar settings come from the account when newer, and go back as they change. */
export function useCalendarPrefsOnline(personId: PersonId, client: SupabaseClient | null): void {
  useEffect(() => {
    if (!client) {
      online = null;
      return;
    }
    online = { client, personId };
    const read = async () => {
      const { data, error } = await client.from('liferos_prefs').select('data').eq('person_id', personId).eq('kind', 'calendar').maybeSingle();
      if (error) return;
      const here = store.read(personId);
      const there = data?.data as Partial<CalendarPrefs> | undefined;
      if (there?.updatedAt && there.updatedAt > here.updatedAt) store.replace(personId, { ...DEFAULT_CALENDAR_PREFS, ...there, workingHours: { ...DEFAULT_CALENDAR_PREFS.workingHours, ...(there.workingHours ?? {}) } } as CalendarPrefs);
      else if (here.updatedAt && (!there?.updatedAt || here.updatedAt > there.updatedAt)) void client.from('liferos_prefs').upsert({ person_id: personId, kind: 'calendar', data: here }, { onConflict: 'person_id,kind' });
    };
    void read();
    const again = () => document.visibilityState === 'visible' && void read();
    window.addEventListener('focus', again);
    return () => {
      window.removeEventListener('focus', again);
      if (online?.client === client) online = null;
    };
  }, [personId, client]);
}
