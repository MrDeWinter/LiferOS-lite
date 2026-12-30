// The Academy's progress row online (src/lib/academyProgress.ts), where the games keep their runs: a save comes back to
// every window through realtime, and a window must not answer its own save, or a copy it already agrees with, with
// another save. Here a stand-in database keeps the row as Postgres' jsonb does (an object's keys in its own order:
// shorter first, then by bytes) and sends every save back to the window as realtime does. Before 2026-12-09 the window
// compared copies as plain JSON text, never matched what came back, and saved again for ever: 7 million saves, five
// million realtime messages and 125 GB of traffic in four days.
import assert from 'node:assert/strict';
import { connectAcademyOnline } from 'LIB/academyProgress';
import { changeGames, gamesData } from 'LIB/games/store';
import { newer, NEW_GAMES } from 'LIB/games/data';
import { stableJson } from 'LIB/jsonText';

// What the browser gives the module.
const g = globalThis as Record<string, unknown>;
g.window = new EventTarget();
g.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };

/** An object as jsonb hands it back: keys shorter first, then by their bytes, all the way down. */
function asJsonb(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(asJsonb);
  if (!value || typeof value !== 'object') return value;
  const keys = Object.keys(value).sort((a, b) => a.length - b.length || (Buffer.from(a) < Buffer.from(b) ? -1 : Buffer.from(a) > Buffer.from(b) ? 1 : 0));
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = asJsonb((value as Record<string, unknown>)[k]);
  return out;
}

let row: Record<string, unknown> | null = null;
let saves = 0;
const listeners: ((payload: { new: { data: unknown } }) => void)[] = [];
const echo = () => setTimeout(() => listeners.forEach((l) => l({ new: { data: JSON.parse(JSON.stringify(row)) } })), 5);
const client = {
  from: () => ({
    upsert: (record: { data: Record<string, unknown> }) => {
      saves += 1;
      row = asJsonb(JSON.parse(JSON.stringify(record.data))) as Record<string, unknown>;
      echo();
      return Promise.resolve({ error: null });
    },
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: row ? { data: JSON.parse(JSON.stringify(row)) } : null }) }) }),
  }),
  channel: () => {
    const channel = {
      on: (_event: string, _filter: unknown, listener: (payload: { new: { data: unknown } }) => void) => (listeners.push(listener), channel),
      subscribe: (status: (s: string) => void) => (setTimeout(() => status('SUBSCRIBED'), 1), channel),
    };
    return channel;
  },
  removeChannel: () => undefined,
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Longer than the window waits before answering a copy (5 s). */
const SETTLE_MS = 6_000;

await connectAcademyOnline(client as never, 'person-1');
await wait(50);
assert.equal(saves, 0, 'opening reads the row and saves nothing');

// A change in this window is saved once; its copy coming back is not saved again.
const gold = gamesData().gold;
changeGames((d) => ({ ...d, gold: d.gold + 5 }));
await wait(SETTLE_MS);
assert.equal(saves, 1, `a change is saved once, not again when it comes back (${saves} saves)`);
assert.equal(gamesData().gold, gold + 5);

// A newer copy from another device is taken in, and agreed with: nothing to save.
const elsewhere = { ...gamesData(), gold: 999, updatedAt: new Date(Date.now() + 60_000).toISOString() };
row = asJsonb({ ...row, solvedIds: ['a-puzzle'], games: elsewhere }) as Record<string, unknown>;
echo();
await wait(SETTLE_MS);
assert.equal(gamesData().gold, 999, 'the newer copy from elsewhere is taken in');
assert.equal(saves, 1, `a copy this window agrees with isn't saved again (${saves} saves)`);

// An older copy (a device that was away) is answered with this window's, once, and that answer isn't answered again.
row = asJsonb({ ...row, games: { ...elsewhere, gold: 1, updatedAt: '2026-01-01T00:00:00.000Z' } }) as Record<string, unknown>;
echo();
await wait(SETTLE_MS);
assert.equal(saves, 2, `an older copy is answered once with the newer (${saves} saves)`);
assert.equal((row!.games as { gold: number }).gold, 999, 'and the row holds the newer copy again');
assert.deepEqual(row!.solvedIds, ['a-puzzle'], 'with the solved puzzles kept');

// Two copies saved at the same moment: every window keeps the same one, whichever it had.
const a = { ...NEW_GAMES, gold: 10, updatedAt: '2026-12-09T10:00:00.000Z' };
const b = { ...NEW_GAMES, gold: 20, updatedAt: '2026-12-09T10:00:00.000Z' };
assert.equal(newer(a, b), newer(b, a), 'a tie is settled the same way in every window');

// Key order never makes two copies differ.
assert.equal(stableJson({ b: 1, a: { d: [1, { f: 2, e: 3 }], c: undefined } }), stableJson(asJsonb({ a: { d: [1, { e: 3, f: 2 }] }, b: 1 })));

console.log(`${saves} saves for two changes, nothing echoed`);
process.exit(0);
