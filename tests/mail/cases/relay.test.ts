// The mail relay's new doors: it sends only invitations of the kinds mail apps know (and at most 256 KB), answers
// "which of these got an answer" with nothing when nothing is asked, and only sets LiferOS's own labels.
import assert from 'node:assert/strict';
// @ts-expect-error plain JavaScript
import { handleMailAction, KEYWORD } from '../../../vite-plugins/mail/relay.mjs';

const account = { email: 'me@mine.dk', name: 'Me', username: 'me', password: 'x', imap: { host: 'imap.example.com', port: 993, secure: true }, smtp: { host: 'smtp.example.com', port: 465, secure: true } };
const mail = (icalEvent: unknown) => ({ to: [{ name: '', address: 'ann@acme.dk' }], cc: [], bcc: [], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi', files: [], icalEvent });

const bad = await handleMailAction('send', { account, mail: mail({ method: 'EVIL', content: 'BEGIN:VCALENDAR' }) });
assert.equal(bad.status, 400);
assert.match(bad.json.error, /kind of calendar invitation/);

const notCalendar = await handleMailAction('send', { account, mail: mail({ method: 'REQUEST', content: '<script>' }) });
assert.equal(notCalendar.status, 400);
assert.match(notCalendar.json.error, /isn’t one LiferOS can send/);

const huge = await handleMailAction('send', { account, mail: mail({ method: 'REQUEST', content: `BEGIN:VCALENDAR\r\n${'X'.repeat(300 * 1024)}` }) });
assert.equal(huge.status, 400);

const nothing = await handleMailAction('answers', { account, messageIds: [] });
assert.deepEqual(nothing.json, { answered: [] });

assert.ok(KEYWORD.test('$LiferOS_clients'));
assert.ok(!KEYWORD.test('\\Deleted'));
assert.ok(!KEYWORD.test('$LiferOS_bad name'));

console.log('invitations checked before anything is sent');
