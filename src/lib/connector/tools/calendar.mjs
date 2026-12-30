// The calendar's tools (area `calendar`, see ../areas.mjs): the person's own calendar in LiferOS (Workspace →
// Calendar), with its Google calendars kept in step, and "Find a time" from LiferOS people's busy times. Same rules
// as crm.mjs: `needs` are all required, either `part.right` (`events`, `busy`) or an outward action (`inviting`).
// Google's sign-in is never part of any answer, and other people's busy times never say what they are.

const read = { readOnlyHint: true };
const change = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
const remove = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };
const outward = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description) => ({ type: 'string', description });

const when = text('A moment, ISO 8601 with its offset ("2026-11-05T09:00:00+01:00"), or a day ("2026-11-05") for all-day events.');
const eventId = text('The event’s id, from calendar_list_events.');
const attendees = { type: 'array', items: text('An email address, or "Name <address>".'), description: 'Who it’s with (invited by email when invitations are sent).' };
const eventFields = {
  title: text('What it is.'),
  start: when,
  end: when,
  allDay: { type: 'boolean', description: 'An all-day event (start and end are days; end is the day after the last).' },
  timeZone: text('Where it’s planned (IANA, "Europe/Copenhagen"); the person’s own when left out.'),
  location: text('Where, for an event in person (an address or a place’s name).'),
  online: { type: 'string', enum: ['meet', 'none'], description: '"meet": a Google Meet link is made for it (needs the person’s Google connection).' },
  attendees,
  notes: text('The agenda or notes.'),
  calendarId: text('Which of the person’s calendars (calendar_list_calendars); their default when left out.'),
  repeats: text('An iCalendar RRULE ("FREQ=WEEKLY;BYDAY=MO"), or "none".'),
  reminderMinutes: { type: 'integer', minimum: 0, maximum: 10080, description: 'A reminder this many minutes before.' },
  showAs: { type: 'string', enum: ['busy', 'free', 'tentative', 'away'] },
  private: { type: 'boolean' },
};

export const CALENDAR_TOOLS = [
  {
    name: 'calendar_list_calendars',
    title: 'Calendars',
    description: 'The person’s calendars in LiferOS: id, name, whether it’s their own or a Google calendar kept in step, and which one new events go to.',
    needs: ['events.read'],
    annotations: read,
    inputSchema: obj({}),
  },
  {
    name: 'calendar_list_events',
    title: 'Events',
    description:
      'What’s on between two moments (at most 62 days at a time): each time an event happens (repeating ones once per time), with its id, title, start and end, where, whether it’s online, who’s on it and their answers, and the person’s own answer to an invitation. Private events come back as "Private" with only their times.',
    needs: ['events.read'],
    annotations: read,
    inputSchema: obj({ from: when, to: when, calendarId: text('Only this calendar.') }, ['from', 'to']),
  },
  {
    name: 'calendar_get_event',
    title: 'An event',
    description: 'One event whole: its notes, repeats, people and their answers, its link to an email, CRM records and a page of notes.',
    needs: ['events.read'],
    annotations: read,
    inputSchema: obj({ id: eventId }, ['id']),
  },
  {
    name: 'calendar_find_time',
    title: 'Find a time',
    description:
      'Free times for a meeting of `minutes` inside the person’s working hours, the next `days` days, where neither the person nor the LiferOS people among `attendees` are busy (others’ busy times say only that they’re busy). People outside LiferOS can’t be checked: say so.',
    needs: ['busy.read'],
    annotations: read,
    inputSchema: obj({ minutes: { type: 'integer', minimum: 15, maximum: 480 }, attendees, from: when, days: { type: 'integer', minimum: 1, maximum: 21 } }, ['minutes']),
  },
  {
    name: 'calendar_create_event',
    title: 'Add an event',
    description:
      'Adds an event or a meeting to the person’s calendar. Invitations are not sent by this: calendar_send_invitations does that, as the person allowed. A meeting with CRM people goes on their timelines.',
    needs: ['events.create'],
    annotations: change,
    inputSchema: obj(eventFields, ['title', 'start', 'end']),
  },
  {
    name: 'calendar_update_event',
    title: 'Change an event',
    description: 'Changes an event the person organises (only what’s given). Someone else’s invitation can’t be changed, only answered by the person. People already invited learn of the change only when calendar_send_invitations is used.',
    needs: ['events.edit'],
    annotations: change,
    inputSchema: obj({ id: eventId, ...eventFields }, ['id']),
  },
  {
    name: 'calendar_delete_event',
    title: 'Delete an event',
    description: 'Takes an event the person organises out of their calendar (every time it repeats). One that people were invited to needs its cancellation sent first (calendar_send_invitations with cancel).',
    needs: ['events.delete'],
    annotations: remove,
    inputSchema: obj({ id: eventId }, ['id']),
  },
  {
    name: 'calendar_send_invitations',
    title: 'Send invitations',
    description:
      'Sends a meeting’s invitation (or, with cancel, its cancellation) from the person’s own mailbox to everyone on it, so their calendars show Accept, Tentative and Decline. It reaches other people, so it follows what the person allowed: it may wait for their approval.',
    needs: ['inviting'],
    annotations: outward,
    inputSchema: obj({ id: eventId, cancel: { type: 'boolean' } }, ['id']),
  },
];
