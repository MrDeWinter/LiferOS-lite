import type { PersonId } from '../../types';
import type { CalEvent } from './types';
import type { CrmRecord } from '../../types/crm';
import { crmState, logMeeting } from '../crm/store';
import { crmPeopleFor } from '../crm/emails';
import { repeatWords } from './recur';
import { weekdayNames } from '../region';

/**
 * Meetings on CRM timelines: a meeting in the person's calendar with leads or contacts goes on their timelines (and
 * the records it was made from), one entry per meeting, brought up to date when it changes. Only in spaces the
 * person may edit; never anything private (a private meeting goes on as "Meeting", without its place or people).
 */
export function logMeetingOnTimelines(personId: PersonId, event: CalEvent): number {
  const s = crmState();
  if (s.status !== 'ready' || event.deleted) return 0;
  const people = event.attendees.map((a) => a.email);
  if (event.organizer && !event.isOrganizer) people.push(event.organizer.email);
  const matches = crmPeopleFor(s, personId, people).filter((m) => m.canEdit);
  const records = new Map<string, CrmRecord>(matches.map((m) => [m.record.id, m.record]));
  for (const id of event.links?.recordIds ?? []) {
    const r = s.records.find((x) => x.id === id);
    if (r) records.set(r.id, r);
  }
  if (!records.size) return 0;
  const names = weekdayNames('long');
  const meeting = {
    uid: event.uid,
    title: event.private ? 'Meeting' : event.title,
    start: event.start,
    end: event.end,
    ...(event.allDay ? { allDay: true } : {}),
    ...(event.private ? {} : { where: event.location || undefined, online: Boolean(event.online) || undefined }),
    people: event.private ? [] : event.attendees.map((a) => ({ name: a.name, address: a.email })),
    ...(event.rrule ? { repeats: repeatWords(event.rrule, (i) => names[i] ?? '') } : {}),
    ...(event.status === 'cancelled' ? { cancelled: true } : {}),
  };
  let logged = 0;
  for (const record of records.values()) if (logMeeting(personId, record, meeting)) logged += 1;
  return logged;
}
