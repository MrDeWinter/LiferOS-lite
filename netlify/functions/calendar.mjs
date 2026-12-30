// The Temple's calendars on the website: the same module as the desktop app's (vite-plugins/calendar/feeds.mjs), at
// the same address. Each request carries the person's calendar addresses from their own browser; nothing is stored.
// Only for people signed in to this LiferOS, so the website isn't an open proxy.

import { CALENDAR_PATH, CalendarError, readCalendars } from '../../vite-plugins/calendar/feeds.mjs';
import { admit, reply } from '../lib/liferos.mjs';

export default async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Calendars are read with POST.' });
  const gate = await admit(request, { what: 'calendar', perMinute: 60 });
  if (gate.response) return gate.response;
  let body;
  try {
    body = JSON.parse((await request.text()) || '{}');
  } catch {
    return reply(400, { error: 'The calendar request wasn’t readable.' });
  }
  try {
    return reply(200, await readCalendars(body.calendars, body.from, body.to));
  } catch (error) {
    return reply(error instanceof CalendarError ? 400 : 500, { error: error instanceof CalendarError ? error.message : 'The calendar couldn’t be read.' });
  }
};

export const config = { path: CALENDAR_PATH };
