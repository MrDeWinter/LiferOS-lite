import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { eventsOnDay, type CalendarEvent } from 'TEMPLE/calendar';
// Plain JavaScript, the desktop's and the website's calendar reader.
import { eventsOf } from '../../../vite-plugins/calendar/feeds.mjs';

process.env.TZ = 'Europe/Malta';
const text = fs.readFileSync(path.join(process.cwd(), 'tests', 'temple', 'fixtures', 'calendar.ics'), 'utf8');
const events = eventsOf(text, 'Work', new Date('2026-10-19T00:00:00Z'), new Date('2026-10-28T00:00:00Z')) as CalendarEvent[];

// Repeats, a skipped day, a moved meeting, the clock change, all-day days, cancelled events left out.
assert.deepEqual(
  events.map((e) => `${e.start} ${e.title}`),
  ['2026-10-19T07:30:00.000Z Team stand-up', '2026-10-23T09:00:00.000Z Team stand-up (moved)', '2026-10-26T08:30:00.000Z Team stand-up', '2026-10-26 Day off', '2026-10-24T08:00:00.000Z Dentist'],
);
assert.equal(events.find((e) => e.title === 'Dentist')?.location, 'Valletta');

// A day's events: timed ones that touch it, and all-day ones that cover it (the end day is the day after).
assert.deepEqual(eventsOnDay(events, '2026-10-26').map((e) => e.title).sort(), ['Day off', 'Team stand-up']);
assert.deepEqual(eventsOnDay(events, '2026-10-27').map((e) => e.title), [], 'an all-day event ends the day before its end');
assert.deepEqual(eventsOnDay(events, '2026-10-21').map((e) => e.title), [], 'the skipped Wednesday');
assert.deepEqual(eventsOnDay(events, '2026-10-23').map((e) => e.title), ['Team stand-up (moved)']);

console.log('calendars: repeats, exceptions, time zones, a day’s events');
