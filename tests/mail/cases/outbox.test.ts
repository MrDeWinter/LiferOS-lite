// The outbox: an email is sent once even when two windows go for it at the same moment, a scheduled one that's three
// hours late is Missed and not sent, Undo takes one back before it goes, and a failed one waits with its reason.
import assert from 'node:assert/strict';
import { installBrowser, installClock } from '../../social/rules/_fakes';
import { calls } from './_outboxStubs';

installBrowser();
const clock = installClock('2026-11-04T10:00:00Z');
const account = { id: 'box1', email: 'me@mine.dk', name: 'Me', username: 'me', password: 'x', imap: { host: 'imap.x.dk', port: 993, secure: true }, smtp: { host: 'smtp.x.dk', port: 465, secure: true }, sentAutomatically: true, signature: '', addedAt: '' };
localStorage.setItem('liferos.mail.v1.p1', JSON.stringify({ accounts: [account] }));

const { queueEmail, deliver, takeBack, outboxOf, sendNow } = await import('../../../src/lib/mail/outbox');

const mail = (subject: string) => ({ to: [{ name: 'Ann', address: 'ann@acme.dk' }], cc: [], bcc: [], subject, html: '<p>Hi</p>', text: 'Hi', files: [] });
const base = (subject: string, sendAt: string, kind: 'undo' | 'scheduled' = 'scheduled') => ({
  personId: 'p1',
  accountId: 'box1',
  kind,
  mail: mail(subject),
  text: 'Hi',
  sendAt,
  draft: { to: 'ann@acme.dk', cc: '', bcc: '', subject, html: '<p>Hi</p>', files: [], includeOriginal: true, kind: 'new' as const },
});

// Two windows at once: one sends, the other finds it taken.
const one = await queueEmail(base('Once', '2026-11-04T10:00:00Z'));
const results = await Promise.all([deliver(one.id), deliver(one.id)]);
assert.deepEqual([...results].sort(), ['sent', 'taken']);
assert.equal(calls.sent.filter((m) => m.subject === 'Once').length, 1, 'sent once');
assert.equal((await outboxOf('p1')).find((i) => i.id === one.id)?.status, 'sent');
assert.equal(calls.logged, 1);
assert.equal(calls.noted, 1);

// Not due yet: nothing happens.
const later = await queueEmail(base('Later', '2026-11-04T12:00:00Z'));
assert.equal(await deliver(later.id), 'taken');
assert.equal(calls.sent.length, 1);

// Its time came while LiferOS was closed, more than three hours ago: Missed, not sent by surprise.
clock.set('2026-11-04T15:30:00Z');
assert.equal(await deliver(later.id), 'missed');
assert.equal(calls.sent.length, 1);
// Send now sends it after all.
await sendNow(later.id);
assert.equal(calls.sent.filter((m) => m.subject === 'Later').length, 1);

// Undo: taken back before it goes, it never goes.
const undo = await queueEmail(base('Oops', new Date(Date.now() + 10_000).toISOString(), 'undo'));
const back = await takeBack(undo.id);
assert.equal(back?.draft.subject, 'Oops');
assert.equal(await deliver(undo.id), 'taken');
assert.ok(!calls.sent.some((m) => m.subject === 'Oops'));
// One already sent can't be taken back.
assert.equal(await takeBack(one.id), null);

// The mail server refuses: it waits, with the reason, and isn't marked sent.
calls.failNext = true;
const failing = await queueEmail(base('Fails', clock.iso()));
assert.equal(await deliver(failing.id), 'failed');
const failed = (await outboxOf('p1')).find((i) => i.id === failing.id);
assert.equal(failed?.status, 'failed');
assert.match(failed?.problem ?? '', /didn’t answer/);
await sendNow(failing.id);
assert.equal((await outboxOf('p1')).find((i) => i.id === failing.id)?.status, 'sent');

console.log(`${calls.sent.length} emails sent, each once`);
process.exit(0);
