// Live editing's room (src/lib/collab/pageRoom.ts) in plain Node: rooms joined through an in-memory hub that can drop
// messages, so what matters is tested without a network: who starts a page, two windows opening it at the same moment,
// typing that merges, big messages, a connection that drops and comes back, and the people in the room.
// Needs nothing running. Run: npm run test:workspace:room
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as Y from 'yjs';
import { ROOT, check, finish, outDir, sleep } from '../helpers.mjs';

const require = createRequire(path.join(ROOT, 'package.json'));
const esbuild = require('esbuild');
const out = outDir('room');
const file = path.join(out, 'pageRoom.mjs');
esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src', 'lib', 'collab', 'pageRoom.ts')], bundle: true, platform: 'node', format: 'esm', outfile: file, external: ['yjs', 'y-protocols/awareness'] });
const { PageRoom, JOIN_WAIT_MS, PART_CHARS, SEED_WAIT_MS } = await import(`${pathToFileURL(file).href}?${Date.now()}`);

/** An in-memory "network": a connector per room, delivery a moment later, and a way to cut one room off. */
function hub() {
  const members = new Set();
  const sent = [];
  const connector = () => (handlers) => {
    const member = { handlers, down: false };
    members.add(member);
    setTimeout(() => !member.down && handlers.up(), 0);
    return {
      send: (message) => {
        sent.push(message);
        if (member.down) return;
        for (const other of members) if (other !== member && !other.down) setTimeout(() => !other.down && other.handlers.message(JSON.parse(JSON.stringify(message))), 1);
      },
      close: () => members.delete(member),
    };
  };
  return { connector, sent };
}

const user = (name) => ({ id: name, name, color: '#5e6ad2' });
const textOf = (room) => room.doc.getText('t').toString();
const wait = (ms) => sleep(ms);

// ---- The first window starts the page; the second takes it from the first ----------------------------------
{
  const net = hub();
  const a = new PageRoom(net.connector(), user('Alex'));
  check(a.status === 'joining' && !a.ready, 'a window joining isn’t ready yet');
  await wait(JOIN_WAIT_MS + 150);
  check(a.status === 'live' && a.needsSeed && a.ready, 'alone, a window starts the page');
  a.doc.getText('t').insert(0, 'Hello');
  a.markSeeded();
  const b = new PageRoom(net.connector(), user('Nora'));
  await wait(200);
  check(b.status === 'live' && !b.needsSeed, 'the next window takes the page from the first, quickly', `${b.status} seed=${b.needsSeed}`);
  check(textOf(b) === 'Hello' && b.seeded && b.ready, 'and has its text');

  // Typing in both at once merges.
  a.doc.getText('t').insert(5, ' from Alex');
  b.doc.getText('t').insert(0, '>> ');
  await wait(200);
  check(textOf(a) === textOf(b) && textOf(a).includes('Hello') && textOf(a).includes('from Alex') && textOf(a).includes('>> '), 'typing in both at once merges into the same text', `${textOf(a)} | ${textOf(b)}`);

  // Who is here.
  check(a.peers().length === 1 && a.peers()[0].user.name === 'Nora' && b.peers()[0].user.name === 'Alex', 'each sees the other in the room');
  a.setPointer({ x: 12, y: 34 });
  await wait(100);
  check(JSON.stringify(b.peers()[0].pointer) === '{"x":12,"y":34}', 'and where their pointer is');
  b.destroy();
  await wait(400);
  check(a.peers().length === 0, 'someone who leaves is gone from the room');

  // A big change (a picture pasted in) goes in parts and arrives whole.
  const c = new PageRoom(net.connector(), user('Nora'));
  await wait(200);
  const big = 'x'.repeat(PART_CHARS * 2 + 500);
  a.doc.getText('t').insert(0, big);
  await wait(300);
  check(textOf(c) === textOf(a) && textOf(c).length > PART_CHARS * 2, 'a change bigger than a message goes in parts and arrives whole', `${textOf(c).length}`);
  check(net.sent.some((m) => m.t === 'part'), 'in parts');
  a.destroy();
  c.destroy();
}

// ---- Two windows opening the page at the same moment: exactly one starts it ---------------------------------
{
  const net = hub();
  const a = new PageRoom(net.connector(), user('Alex'));
  const b = new PageRoom(net.connector(), user('Nora'));
  await wait(JOIN_WAIT_MS + 400);
  check(a.status === 'live' && b.status === 'live', 'both get into the room');
  check([a, b].filter((r) => r.needsSeed).length === 1, 'and only one starts the page', `a=${a.needsSeed} b=${b.needsSeed}`);
  const starter = a.needsSeed ? a : b;
  const other = starter === a ? b : a;
  starter.doc.getText('t').insert(0, 'Whole page');
  starter.markSeeded();
  await wait(200);
  check(textOf(other) === 'Whole page' && other.ready, 'the other opens on the starter’s text, not its own copy', textOf(other));
  a.destroy();
  b.destroy();
}

// ---- Three windows at once ----------------------------------------------------------------------------------
{
  const net = hub();
  const rooms = ['Alex', 'Nora', 'Sam'].map((n) => new PageRoom(net.connector(), user(n)));
  await wait(JOIN_WAIT_MS + 600);
  check(rooms.every((r) => r.status === 'live') && rooms.filter((r) => r.needsSeed).length === 1, 'with three windows at once, still only one starts the page', rooms.map((r) => r.needsSeed).join(','));
  rooms.forEach((r) => r.destroy());
}

// ---- The starter never delivers its text: the next window starts the page itself ---------------------------
{
  const net = hub();
  const a = new PageRoom(net.connector(), user('Alex'));
  await wait(JOIN_WAIT_MS + 150);
  check(a.needsSeed, 'the first window is to start the page');
  // (it never does: it goes away without putting the text in)
  const b = new PageRoom(net.connector(), user('Nora'));
  await wait(300);
  check(!b.needsSeed && !b.ready, 'the next window waits for the text');
  await wait(SEED_WAIT_MS + 300);
  check(b.needsSeed && b.ready, 'and starts the page itself when it never comes');
  a.destroy();
  b.destroy();
}

// ---- A connection that drops and comes back ------------------------------------------------------------------
{
  // Each connector is kept, so the test can cut one side off and bring it back.
  const net2 = hub();
  const connectors = {};
  const mk = (name) => {
    const base = net2.connector();
    return (handlers) => {
      const transport = base(handlers);
      connectors[name] = { handlers, transport };
      return transport;
    };
  };
  const x = new PageRoom(mk('x'), user('Alex'));
  await wait(JOIN_WAIT_MS + 150);
  x.doc.getText('t').insert(0, 'One');
  x.markSeeded();
  const y = new PageRoom(mk('y'), user('Nora'));
  await wait(250);
  // y's side goes quiet: it neither hears nor is heard.
  const realSend = connectors.y.transport.send;
  connectors.y.transport.send = () => {};
  const realMessage = y.receive;
  y.receive = () => {};
  x.doc.getText('t').insert(3, ' + Alex while away');
  y.doc.getText('t').insert(0, 'Nora while away: ');
  await wait(200);
  check(textOf(x) !== textOf(y), 'while one connection is down, the two differ');
  // It comes back.
  connectors.y.transport.send = realSend;
  y.receive = realMessage;
  connectors.y.handlers.up();
  await wait(400);
  check(textOf(x) === textOf(y) && textOf(x).includes('Alex while away') && textOf(x).includes('Nora while away'), 'when it comes back they swap what was missed and agree', `${textOf(x)} | ${textOf(y)}`);
  x.destroy();
  y.destroy();
}

// ---- A room that can't be joined -----------------------------------------------------------------------------
{
  let handlers;
  const room = new PageRoom((h) => {
    handlers = h;
    setTimeout(() => h.failed('Unauthorized'), 0);
    return { send() {}, close() {} };
  }, user('Alex'));
  await wait(50);
  check(room.status === 'unavailable' && room.reason === 'Unauthorized' && !room.ready, 'a room the person isn’t allowed into is unavailable, with the reason');
  void handlers;
  room.destroy();
}

check(Y.encodeStateVector(new Y.Doc()).length > 0, 'yjs is installed');
finish();
