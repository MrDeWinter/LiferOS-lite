import assert from 'node:assert/strict';
import { DamagedVault, WrongPassword, fingerprint, lockKey, newVaultId, newVaultKey, openWith, sealWith, unlockKey } from 'LIB/vault/crypto';
import { joined, planSync, type SyncBase, type VaultEntries } from 'LIB/vault/merge';

// Keys that follow a person's account (every key, under the admin's switch, safely).
// Here: the sealing (nothing opens without the password; nothing can be moved between people or vaults) and how two
// devices agree (nothing either added is lost; a change made later wins).

const me = '11111111-1111-1111-1111-111111111111';
const other = '22222222-2222-2222-2222-222222222222';
const vault = newVaultId();
const raw = newVaultKey();

// ---- Sealing ----
assert.match(vault, /^[A-Za-z0-9_-]{16,64}$/, 'a vault id the database accepts');
const lock = await lockKey(raw, 'correct horse battery', me, vault);
assert.equal(lock.rounds, 600_000);
assert.equal(lock.key.length, 64, 'the sealed vault key is the shape the database checks');
assert.ok(!JSON.stringify(lock).includes('correct horse'), 'the password is nowhere in what goes online');
assert.deepEqual(await unlockKey(lock, 'correct horse battery', me, vault), raw, 'the password opens it');
await assert.rejects(() => unlockKey(lock, 'wrong horse battery', me, vault), WrongPassword, 'another password doesn’t');
await assert.rejects(() => unlockKey(lock, 'correct horse battery', other, vault), WrongPassword, 'nor does it open as someone else’s');
await assert.rejects(() => unlockKey(lock, 'correct horse battery', me, newVaultId()), WrongPassword, 'nor as another vault');
await assert.rejects(() => unlockKey({ ...lock, rounds: 1000 }, 'correct horse battery', me, vault), DamagedVault, 'a lock with fewer rounds is refused, not tried');
const again = await lockKey(raw, 'correct horse battery', me, vault);
assert.notEqual(again.salt, lock.salt, 'each lock has its own salt');

const keys = { 'settings.giphyApiKey': { value: 'giphy-secret-123', at: '2026-12-29T10:00:00Z' } };
const sealed = await sealWith(raw, me, vault, { v: 1, entries: keys });
assert.ok(!sealed.data.includes('giphy') && !atob(sealed.data).includes('giphy-secret'), 'the keys are unreadable sealed');
assert.match(sealed.iv, /^[A-Za-z0-9+/]{16}$/);
assert.deepEqual((await openWith<{ entries: VaultEntries }>(raw, me, vault, sealed)).entries, keys, 'the vault key opens them');
await assert.rejects(() => openWith(raw, other, vault, sealed), DamagedVault, 'sealed keys can’t be passed off as someone else’s');
await assert.rejects(() => openWith(newVaultKey(), me, vault, sealed), DamagedVault, 'another key doesn’t open them');
const flipped = sealed.data.slice(0, -4) + (sealed.data.slice(-4, -3) === 'A' ? 'B' : 'A') + sealed.data.slice(-3);
await assert.rejects(() => openWith(raw, me, vault, { ...sealed, data: flipped }), DamagedVault, 'a changed copy is refused, never half-read');
assert.notEqual((await sealWith(raw, me, vault, { v: 1, entries: keys })).iv, sealed.iv, 'a fresh IV each save');

// ---- Two devices agreeing ----
const names = [
  { name: 'settings.giphyApiKey', merge: 'whole' as const },
  { name: 'mail', merge: 'accounts' as const },
  { name: 'calendars', merge: 'list' as const },
];
const P = async (values: Record<string, string | null>) => Object.fromEntries(await Promise.all(names.map(async ({ name }) => [name, await fingerprint(values[name] ?? null)])));
const valuesOf = (e: VaultEntries) => Object.fromEntries(Object.entries(e).map(([n, x]) => [n, x.value]));
const box = (...ids: string[]) => JSON.stringify({ accounts: ids.map((id) => ({ id, email: `${id}@example.com`, password: `pw-${id}` })), lastFolder: {} });
const plan = async (local: Record<string, string | null>, remote: VaultEntries | null, base: SyncBase | null, now = '2026-12-29T12:00:00Z') =>
  planSync({ names, local, localPrints: await P(local), remote, remotePrints: await P(remote ? valuesOf(remote) : {}), base, now });
const baseOf = async (values: Record<string, string | null>, dirty: Record<string, string> = {}): Promise<SyncBase> => ({ vaultId: vault, prints: await P(values), dirty });

// The first device puts what it has in.
let p = await plan({ 'settings.giphyApiKey': 'g1', mail: box('home') }, null, null);
assert.ok(p.send);
assert.deepEqual(valuesOf(p.entries), { 'settings.giphyApiKey': 'g1', mail: box('home') }, 'the first device sends its keys');
let account = p.entries;

// A new device (nothing here yet) gets them, and sends nothing over them.
p = await plan({}, account, null);
assert.deepEqual(p.toLocal, { 'settings.giphyApiKey': 'g1', mail: box('home') }, 'a new device gets every key at once');
assert.equal(p.send, false, '…and its emptiness never wipes the account');

// A new device that has its own mailbox already: both mailboxes kept, the account's GIPHY key wins the clash.
p = await plan({ 'settings.giphyApiKey': 'g-old', mail: box('work') }, account, null);
assert.equal(p.toLocal['settings.giphyApiKey'], 'g1', 'a device joining takes the account’s key in a clash');
assert.deepEqual(JSON.parse(p.toLocal.mail!).accounts.map((a: { id: string }) => a.id), ['home', 'work'], 'and its own mailbox is joined in, not lost');
assert.ok(p.send && JSON.parse(p.entries.mail.value!).accounts.length === 2, 'the joined list goes to the account');

// In step: a change here goes; a change there comes.
const synced = { 'settings.giphyApiKey': 'g1', mail: box('home') };
p = await plan({ ...synced, 'settings.giphyApiKey': 'g2' }, account, await baseOf(synced));
assert.ok(p.send && p.entries['settings.giphyApiKey'].value === 'g2' && !Object.keys(p.toLocal).length, 'a new key here is sent');
account = { ...account, mail: { value: box('home', 'shop'), at: '2026-12-29T11:00:00Z' } };
p = await plan(synced, account, await baseOf(synced));
assert.deepEqual(p.toLocal, { mail: box('home', 'shop') }, 'a mailbox added elsewhere arrives here');
assert.equal(p.send, false);

// Taking something out leaves every device.
p = await plan({ ...synced, 'settings.giphyApiKey': null }, { ...account, mail: { value: synced.mail, at: account.mail.at } }, await baseOf(synced));
assert.ok(p.send && p.entries['settings.giphyApiKey'].value === null, 'a key removed here is removed in the account');
p = await plan(synced, { ...account, 'settings.giphyApiKey': { value: null, at: '2026-12-29T11:30:00Z' }, mail: { value: synced.mail, at: account.mail.at } }, await baseOf(synced));
assert.deepEqual(p.toLocal, { 'settings.giphyApiKey': null }, '…and on the other devices');

// Both changed: the later change wins; mailboxes are joined whichever wins.
p = await plan({ ...synced, 'settings.giphyApiKey': 'here' }, { ...account, 'settings.giphyApiKey': { value: 'there', at: '2026-12-29T11:00:00Z' }, mail: { value: synced.mail, at: account.mail.at } }, await baseOf(synced, { 'settings.giphyApiKey': '2026-12-29T11:30:00Z' }));
assert.equal(p.entries['settings.giphyApiKey'].value, 'here', 'the change made later wins');
p = await plan({ ...synced, 'settings.giphyApiKey': 'here' }, { ...account, 'settings.giphyApiKey': { value: 'there', at: '2026-12-29T11:45:00Z' }, mail: { value: synced.mail, at: account.mail.at } }, await baseOf(synced, { 'settings.giphyApiKey': '2026-12-29T11:30:00Z' }));
assert.equal(p.toLocal['settings.giphyApiKey'], 'there', '…from either side');
p = await plan({ ...synced, mail: box('home', 'here') }, { ...account, mail: { value: box('home', 'there'), at: '2026-12-29T11:45:00Z' } }, await baseOf(synced, { mail: '2026-12-29T11:30:00Z' }));
assert.deepEqual(JSON.parse(p.toLocal.mail!).accounts.map((a: { id: string }) => a.id), ['home', 'there', 'here'], 'two devices adding mailboxes at once keep both');
assert.equal(joined('list', JSON.stringify([{ id: 'a' }]), JSON.stringify([{ id: 'a' }, { id: 'b' }])), JSON.stringify([{ id: 'a' }, { id: 'b' }]), 'calendars join by id too');
assert.equal(joined('whole', 'x', 'y'), 'x');

console.log('keys in the account: sealed, never readable without the password, kept the same on every device');
