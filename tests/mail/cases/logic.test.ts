// Rules, Focused and Other, flags' days, repeats, invitations and free times: the logic, without a mailbox.
import assert from 'node:assert/strict';
import type { MailSummary } from '../../../src/lib/mail/types';
import type { CalEvent } from '../../../src/lib/calendar/types';
import { actionsFor, addressMatches, dueDay, mayAutoReply, ruleMatches, rulesFor, withinDays, type MailRule } from '../../../src/lib/mail/rules';
import { occurrencesOf, layoutDay, ruleFor, choiceOf, withEnd } from '../../../src/lib/calendar/recur';
import { readInvites, writeInvite, meetingLinkIn } from '../../../src/lib/calendar/ics';
import { freeTimes } from '../../../src/lib/calendar/busy';
import { placeOf } from '../../../src/lib/mail/focused';
import { EMPTY_PREFS } from '../../../src/lib/mail/prefs';

const email = (patch: Partial<MailSummary> = {}): MailSummary => ({
  uid: 1,
  subject: 'Invoice 42, due Friday',
  from: { name: 'Ann Berg', address: 'ann@acme.dk' },
  to: [{ name: '', address: 'me@mine.dk' }],
  cc: [],
  date: '2026-11-04T09:00:00Z',
  messageId: '<a@acme.dk>',
  seen: false,
  flagged: false,
  answered: false,
  size: 2000,
  attachments: true,
  ...patch,
});
const rule = (patch: Partial<MailRule>): MailRule => ({ id: 'r', name: 'Rule', enabled: true, accountIds: [], match: 'all', conditions: [], exceptions: [], actions: [{ kind: 'archive' }], stop: false, createdAt: '', ...patch });
const ctx = { accountId: 'box1', me: ['me@mine.dk'], crm: null };

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n += 1;
  void name;
};

// ---- Rules -------------------------------------------------------------------------------------------------------
check('addresses, domains and names', () => {
  assert.ok(addressMatches({ name: 'Ann Berg', address: 'ann@acme.dk' }, 'acme.dk'));
  assert.ok(addressMatches({ name: 'Ann Berg', address: 'ann@sub.acme.dk' }, '@acme.dk'));
  assert.ok(addressMatches({ name: 'Ann Berg', address: 'ann@acme.dk' }, 'berg'));
  assert.ok(!addressMatches({ name: 'Ann Berg', address: 'ann@acme.dk' }, 'bob@acme.dk'));
  assert.ok(!addressMatches({ name: 'Ann', address: 'ann@notacme.dk' }, 'acme.dk'));
});
check('conditions, any and all, exceptions, mailboxes, switched off', () => {
  assert.ok(ruleMatches(rule({ conditions: [{ kind: 'from', value: 'acme.dk' }, { kind: 'subject', value: 'receipt, invoice' }] }), email(), ctx));
  assert.ok(!ruleMatches(rule({ conditions: [{ kind: 'from', value: 'acme.dk' }, { kind: 'subject', value: 'receipt' }] }), email(), ctx));
  assert.ok(ruleMatches(rule({ match: 'any', conditions: [{ kind: 'from', value: 'x.dk' }, { kind: 'hasFiles' }] }), email(), ctx));
  assert.ok(!ruleMatches(rule({ conditions: [{ kind: 'hasFiles' }], exceptions: [{ kind: 'from', value: 'ann@acme.dk' }] }), email(), ctx));
  assert.ok(!ruleMatches(rule({ accountIds: ['box2'] }), email(), ctx));
  assert.ok(!ruleMatches(rule({ enabled: false }), email(), ctx));
  assert.ok(ruleMatches(rule({ conditions: [{ kind: 'sentToMeOnly' }] }), email(), ctx));
  assert.ok(!ruleMatches(rule({ conditions: [{ kind: 'sentToMeOnly' }] }), email({ cc: [{ name: '', address: 'bob@x.dk' }] }), ctx));
  assert.ok(ruleMatches(rule({ conditions: [{ kind: 'body', value: 'contract' }] }), email(), { ...ctx, body: 'Please sign the Contract' }));
});
check('CRM conditions', () => {
  const crm = { recordType: 'lead' as const, stage: 'Qualified', spaceId: 's1' };
  assert.ok(ruleMatches(rule({ conditions: [{ kind: 'inCrm', recordType: 'lead', stage: 'qualified' }] }), email(), { ...ctx, crm }));
  assert.ok(!ruleMatches(rule({ conditions: [{ kind: 'inCrm', recordType: 'contact' }] }), email(), { ...ctx, crm }));
  assert.ok(ruleMatches(rule({ conditions: [{ kind: 'notInCrm' }] }), email(), ctx));
});
check('order, stop, and one move last', () => {
  const a = rule({ id: 'a', actions: [{ kind: 'move', folder: 'Receipts' }] });
  const b = rule({ id: 'b', actions: [{ kind: 'flag', due: 'today' }, { kind: 'delete' }], stop: true });
  const c = rule({ id: 'c', actions: [{ kind: 'markRead' }] });
  const applying = rulesFor([a, b, c], email(), ctx);
  assert.deepEqual(applying.map((r) => r.id), ['a', 'b']);
  assert.deepEqual(actionsFor(applying).map((x) => x.kind), ['flag', 'move']);
});
check('automatic replies never go to mailings, machines or yourself', () => {
  assert.ok(mayAutoReply(email(), ctx));
  assert.ok(!mayAutoReply(email({ mailing: true }), ctx));
  assert.ok(!mayAutoReply(email({ from: { name: '', address: 'no-reply@shop.dk' } }), ctx));
  assert.ok(!mayAutoReply(email({ from: { name: '', address: 'me@mine.dk' } }), ctx));
  assert.ok(withinDays({ fromDay: '2026-11-01', untilDay: '2026-11-10' }, '2026-11-04'));
  assert.ok(!withinDays({ untilDay: '2026-11-03' }, '2026-11-04'));
});
check('flags’ days with the week starting Monday', () => {
  const wed = new Date(2026, 10, 4); // Wednesday 4 November 2026
  assert.equal(dueDay('today', wed, 1), '2026-11-04');
  assert.equal(dueDay('tomorrow', wed, 1), '2026-11-05');
  assert.equal(dueDay('this-week', wed, 1), '2026-11-06');
  assert.equal(dueDay('next-week', wed, 1), '2026-11-13');
  assert.equal(dueDay('none', wed, 1), null);
});

// ---- Focused and Other ------------------------------------------------------------------------------------------
check('Focused and Other', () => {
  assert.equal(placeOf(email(), EMPTY_PREFS, undefined, undefined), 'focused');
  assert.equal(placeOf(email({ mailing: true }), EMPTY_PREFS, undefined, undefined), 'other');
  assert.equal(placeOf(email({ from: { name: '', address: 'notifications@github.com' } }), EMPTY_PREFS, undefined, undefined), 'other');
  assert.equal(placeOf(email({ mailing: true }), { ...EMPTY_PREFS, senders: { '@acme.dk': 'focused' } }, undefined, undefined), 'focused');
  assert.equal(placeOf(email(), EMPTY_PREFS, { category: 'newsletter', reason: '', at: '' }, undefined), 'other');
  assert.equal(placeOf(email({ mailing: true }), EMPTY_PREFS, undefined, 'focused'), 'focused');
});

// ---- Repeats ------------------------------------------------------------------------------------------------------
const event = (patch: Partial<CalEvent>): CalEvent => ({
  id: 'ev',
  calendarId: 'c',
  ownerId: 'p',
  uid: 'uid-1@liferos',
  sequence: 0,
  title: 'Stand-up',
  start: new Date(2026, 9, 12, 9, 0).toISOString(),
  end: new Date(2026, 9, 12, 9, 30).toISOString(),
  allDay: false,
  timeZone: 'Europe/Copenhagen',
  attendees: [],
  isOrganizer: true,
  showAs: 'busy',
  reminders: [],
  status: 'confirmed',
  createdAt: '',
  updatedAt: '',
  ...patch,
});
check('a weekly meeting stays at 9:00 across the clock change', () => {
  const weekly = event({ rrule: ruleFor('weekly', new Date(2026, 9, 12)) });
  const times = occurrencesOf(weekly, new Date(2026, 9, 1), new Date(2026, 10, 10));
  assert.equal(times.length, 5); // 12, 19 and 26 October, 2 and 9 November
  for (const t of times) assert.equal(t.start.getHours(), 9);
  assert.notEqual(times[1]!.start.getTimezoneOffset(), times[2]!.start.getTimezoneOffset());
});
check('a time left out, and a time changed on its own', () => {
  const weekly = event({ rrule: 'FREQ=WEEKLY;BYDAY=MO', exdates: [new Date(2026, 9, 19, 9, 0).toISOString()] });
  const moved = event({ id: 'x', recurringId: 'ev', originalStart: new Date(2026, 9, 26, 9, 0).toISOString(), start: new Date(2026, 9, 26, 11).toISOString(), end: new Date(2026, 9, 26, 11, 30).toISOString() });
  const times = occurrencesOf(weekly, new Date(2026, 9, 1), new Date(2026, 10, 3), [moved]);
  assert.deepEqual(times.map((t) => t.start.getDate()), [12, 2]);
  assert.equal(withEnd('FREQ=WEEKLY;BYDAY=MO', { count: 3 }), 'FREQ=WEEKLY;BYDAY=MO;COUNT=3');
  assert.equal(choiceOf('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', new Date()), 'weekdays');
});
check('overlapping events share the day', () => {
  const a = { event: event({}), start: new Date(2026, 10, 4, 9), end: new Date(2026, 10, 4, 10), key: 'a' };
  const b = { event: event({}), start: new Date(2026, 10, 4, 9, 30), end: new Date(2026, 10, 4, 11), key: 'b' };
  const c = { event: event({}), start: new Date(2026, 10, 4, 12), end: new Date(2026, 10, 4, 13), key: 'c' };
  const layout = layoutDay([a, b, c]);
  assert.equal(layout.get('a')!.columns, 2);
  assert.equal(layout.get('b')!.column, 1);
  assert.equal(layout.get('c')!.columns, 1);
});

// ---- Invitations ----------------------------------------------------------------------------------------------
check('an invitation written and read back', () => {
  const meeting = event({
    title: 'Plan, budget; and next steps',
    notes: 'Line one\nLine two',
    location: 'Nyhavn 1, København',
    online: { kind: 'meet', url: 'https://meet.google.com/abc-defg-hij' },
    attendees: [
      { name: 'Ann Berg', email: 'ann@acme.dk', status: 'needs-action' },
      { name: 'Bo', email: 'bo@x.dk', status: 'accepted', optional: true },
    ],
    organizer: { name: 'Me', email: 'me@mine.dk' },
    sequence: 2,
  });
  const ics = writeInvite(meeting, 'REQUEST', { name: 'Me', email: 'me@mine.dk' });
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `a line is too long: ${line}`);
  const [read] = readInvites(ics)!;
  assert.equal(read!.method, 'REQUEST');
  assert.equal(read!.uid, meeting.uid);
  assert.equal(read!.sequence, 2);
  assert.equal(read!.title, meeting.title);
  assert.equal(read!.start, meeting.start);
  assert.equal(read!.end, meeting.end);
  assert.equal(read!.organizer?.email, 'me@mine.dk');
  assert.deepEqual(read!.attendees.map((a) => [a.email, a.status]), [['ann@acme.dk', 'needs-action'], ['bo@x.dk', 'accepted']]);
  assert.ok(read!.notes?.includes('Line two') && read!.notes.includes('Join: https://meet.google.com/abc-defg-hij'));
  assert.equal(meetingLinkIn(read!.notes), 'https://meet.google.com/abc-defg-hij');
});
check('a repeating invitation keeps its time zone', () => {
  const weekly = event({ rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=6', organizer: { name: 'Me', email: 'me@mine.dk' } });
  const ics = writeInvite(weekly, 'REQUEST', { name: 'Me', email: 'me@mine.dk' });
  assert.ok(/BEGIN:VTIMEZONE[\s\S]*TZID:Europe\/Copenhagen[\s\S]*BEGIN:DAYLIGHT[\s\S]*BEGIN:STANDARD|BEGIN:STANDARD[\s\S]*BEGIN:DAYLIGHT/.test(ics), 'the zone and its two times');
  assert.ok(ics.includes('DTSTART;TZID=Europe/Copenhagen:20261012T090000'));
  const [read] = readInvites(ics)!;
  assert.deepEqual(new Set(read!.rrule!.split(';')), new Set('FREQ=WEEKLY;BYDAY=MO;COUNT=6'.split(';')));
  assert.equal(new Date(read!.start).getTime(), new Date(weekly.start).getTime());
});
check('an answer and a cancellation', () => {
  const meeting = event({ organizer: { name: 'Ann', email: 'ann@acme.dk' }, attendees: [{ name: 'Me', email: 'me@mine.dk', status: 'needs-action' }] });
  const [reply] = readInvites(writeInvite(meeting, 'REPLY', { name: 'Me', email: 'me@mine.dk', status: 'tentative', comment: 'Maybe, late' }))!;
  assert.equal(reply!.method, 'REPLY');
  assert.deepEqual(reply!.attendees.map((a) => [a.email, a.status]), [['me@mine.dk', 'tentative']]);
  assert.equal(reply!.comment, 'Maybe, late');
  const [cancel] = readInvites(writeInvite(meeting, 'CANCEL', { name: 'Ann', email: 'ann@acme.dk' }))!;
  assert.equal(cancel!.status, 'cancelled');
  assert.equal(readInvites('not a calendar'), null);
});
check('an all-day event', () => {
  const day = event({ allDay: true, start: '2026-11-20', end: '2026-11-21' });
  const [read] = readInvites(writeInvite(day, 'REQUEST', { name: 'Me', email: 'me@mine.dk' }))!;
  assert.equal(read!.allDay, true);
  assert.equal(read!.start, '2026-11-20');
  assert.equal(read!.end, '2026-11-21');
});

// ---- Free times -----------------------------------------------------------------------------------------------------
check('free times avoid busy times, inside working hours', () => {
  const hours = { days: [1, 2, 3, 4, 5], start: '09:00', end: '17:00' };
  const from = new Date(2026, 10, 4, 8, 10); // Wednesday morning
  const busy = [{ start: new Date(2026, 10, 4, 9), end: new Date(2026, 10, 4, 12) }];
  const times = freeTimes(busy, 60, from, hours, 5, 6);
  assert.ok(times.length > 0);
  for (const t of times) {
    assert.ok(t.start.getHours() >= 9 && t.end.getHours() <= 17 && !(t.end.getHours() === 17 && t.end.getMinutes() > 0));
    assert.ok(!busy.some((b) => b.start < t.end && b.end > t.start));
    assert.ok(t.start.getDay() !== 0 && t.start.getDay() !== 6);
  }
  assert.equal(times[0]!.start.getHours(), 12);
});

console.log(`${n} checks`);
