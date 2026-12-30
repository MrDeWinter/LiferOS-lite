// Keys that follow a person's account (lib/vault), end to end in Chrome: two devices (two browser contexts, each with
// its own storage and IndexedDB) and one stand-in for the online database that keeps the real migration's rules (the
// owner's switch, sealed text only, the version each save replaces). The Web Crypto, the stores and the screens' own
// storage are the real ones. Needs nothing running. Run: npm run test:vault
import path from 'node:path';
import { ROOT, check, finish, puppeteer as loadPuppeteer, sleep, CHROME } from '../helpers.mjs';

const { createServer } = await import('vite');
const react = (await import('@vitejs/plugin-react')).default;

const PORT = 5178;
const ORIGIN = `http://localhost:${PORT}`;
const ME = '11111111-1111-1111-1111-111111111111';
const server = await createServer({
  configFile: false,
  root: ROOT,
  plugins: [react()],
  resolve: { alias: { '@': path.join(ROOT, 'src') } },
  // Only the vault's modules are loaded: nothing to scan ahead.
  optimizeDeps: { entries: [], noDiscovery: true, include: [] },
  server: { port: PORT, strictPort: true, watch: { ignored: ['**/core/**', '**/apps/**', '**/skills/**', '**/tests/.out/**', '**/*.md', '**/dist*/**', '**/release/**'] } },
  logLevel: 'error',
});
await server.listen();

// ---- The online database, as the migration makes it ----
let password = 'first-password-1';
let allowed = false;
let row = null;
const sent = [];
const SEALED = /^[A-Za-z0-9+/]+={0,2}$/;
function query(q) {
  if (q.kind === 'password') return q.password === password;
  if (q.kind === 'rpc') {
    if (q.name !== 'liferos_set_keys_online') return { data: null, error: { message: 'unknown' } };
    allowed = Boolean(q.args.p_on);
    if (!allowed) row = null;
    return { data: allowed, error: null };
  }
  const eq = Object.fromEntries(q.filters);
  if (q.table === 'liferos_options') return { data: { keys_online: allowed }, error: null };
  if (q.op === 'select') return { data: row ? { ...row } : null, error: null };
  if (q.op === 'delete') {
    row = null;
    return { data: null, error: null };
  }
  const next = { ...(row ?? {}), ...q.row };
  sent.push(JSON.stringify(q.row));
  if (!allowed) return { data: null, error: { message: 'new row violates row-level security policy for table "liferos_vaults"' } };
  if (!SEALED.test(next.data) || !/^[A-Za-z0-9+/]{16}$/.test(next.iv)) return { data: null, error: { message: 'violates check constraint "liferos_vaults_sealed"' } };
  const lock = next.lock;
  if (!lock || lock.kdf !== 'PBKDF2-SHA256' || lock.rounds < 600000 || !/^[A-Za-z0-9+/]{64}$/.test(lock.key) || !/^[A-Za-z0-9+/]{22}==$/.test(lock.salt)) return { data: null, error: { message: 'violates check constraint "liferos_vaults_lock"' } };
  if (q.op === 'insert') {
    if (row) return { data: null, error: { message: 'duplicate key value' } };
    row = { ...next, version: 1, updated_at: new Date().toISOString() };
    return { data: [{ updated_at: row.updated_at }], error: null };
  }
  // update … where version = n: nothing when another device saved first; the trigger refuses a version that isn't n+1.
  if (!row || ('version' in eq && eq.version !== row.version)) return { data: [], error: null };
  if (next.version !== row.version + 1) return { data: null, error: { message: 'liferos_vault_stale' } };
  row = { ...next, updated_at: new Date(Date.now() + 1).toISOString() };
  return { data: [{ updated_at: row.updated_at }], error: null };
}

const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({ headless: true, executablePath: CHROME, args: ['--no-first-run', '--no-default-browser-check'] });
const errors = [];

async function device(name) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(`${name}: ${String(e)}`));
  await page.exposeFunction('__vaultDb', (q) => query(q));
  await page.goto(`${ORIGIN}/src/lib/vault/crypto.ts`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
  // The online client, as the store uses it, answered by the stand-in above.
  await page.evaluate((me) => {
    const build = (table) => {
      const q = { kind: 'query', table, op: 'select', filters: [], row: null };
      const b = {
        select: () => b,
        eq: (c, v) => (q.filters.push([c, v]), b),
        maybeSingle: () => b,
        update: (r) => ((q.op = 'update'), (q.row = r), b),
        insert: (r) => ((q.op = 'insert'), (q.row = r), b),
        delete: () => ((q.op = 'delete'), b),
        then: (ok, bad) => window.__vaultDb(q).then(ok, bad),
      };
      return b;
    };
    window.__client = {
      auth: {
        getUser: async () => ({ data: { user: { id: me, email: 'me@example.com' } } }),
        signInWithPassword: async ({ password }) => ((await window.__vaultDb({ kind: 'password', password })) ? { error: null } : { error: { message: 'Invalid login credentials' } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      from: build,
      rpc: (name, args) => window.__vaultDb({ kind: 'rpc', name, args }),
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: async () => {},
    };
  }, ME);
  return page;
}
const run = (page, fn, ...args) => page.evaluate(fn, ...args);
const status = (page) => run(page, async () => (await import('/src/lib/vault/store.ts')).vaultState().status);
const giphy = (page) => run(page, async () => (await import('/src/lib/settings.ts')).getSettings().giphyApiKey);
const mailboxes = (page) => run(page, (me) => (JSON.parse(localStorage.getItem(`liferos.mail.v1.${me}`) ?? '{"accounts":[]}').accounts ?? []).map((a) => a.id).sort().join(','), ME);
const waitFor = async (what, test, ms = 15_000) => {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await test()) return true;
    await sleep(250);
  }
  return false;
};
const reloadOn = (page) => run(page, () => document.dispatchEvent(new Event('visibilitychange')));

try {
  const a = await device('desktop');
  const b = await device('phone');

  // The first device has a GIPHY key and a mailbox with its password.
  await run(a, async (me) => {
    (await import('/src/lib/settings.ts')).updateSettings({ giphyApiKey: 'giphy-key-A1' });
    localStorage.setItem(`liferos.mail.v1.${me}`, JSON.stringify({ accounts: [{ id: 'mb-home', email: 'me@example.com', password: 'mailbox-password-xyz' }], lastFolder: {} }));
    await (await import('/src/lib/vault/store.ts')).connectVault(me, window.__client, true);
  }, ME);
  check((await status(a)) === 'not-allowed', 'while the owner’s switch is off, nothing can go online');
  const refusedOff = await run(a, async () => (await import('/src/lib/vault/store.ts')).startVault('first-password-1').then(() => 'made', (e) => e.message));
  check(/isn’t switched|hasn’t switched/.test(refusedOff) && row === null, 'trying anyway is refused, and nothing is stored', refusedOff);

  await run(a, async () => (await import('/src/lib/vault/store.ts')).setKeysOnline(true));
  check((await status(a)) === 'none', 'the owner switches it on');
  const wrong = await run(a, async () => (await import('/src/lib/vault/store.ts')).startVault('not-my-password').then(() => 'made', (e) => e.message));
  check(/isn’t your LiferOS password/.test(wrong) && row === null, 'it takes only the person’s own LiferOS password', wrong);
  await run(a, async () => (await import('/src/lib/vault/store.ts')).startVault('first-password-1'));
  check((await status(a)) === 'open' && row?.version === 1, 'the person keeps their keys in their account');
  const everything = sent.join('\n') + JSON.stringify(row);
  const decoded = sent.map((s) => { try { const r = JSON.parse(s); return atobNode(r.data ?? '') + atobNode(r.lock?.key ?? ''); } catch { return ''; } }).join('');
  check(!/giphy-key-A1|mailbox-password-xyz|first-password-1/.test(everything + decoded), 'nothing that reached the database can be read: no key, no mailbox password, no LiferOS password');

  // The phone, already signed in: locked until the password opens it.
  await run(b, async (me) => (await import('/src/lib/vault/store.ts')).connectVault(me, window.__client, false), ME);
  check((await status(b)) === 'locked', 'another device signed in finds the keys locked');
  const nope = await run(b, async () => (await import('/src/lib/vault/store.ts')).unlockVault('guess-guess').then(() => 'opened', (e) => e.constructor.name));
  check(nope === 'WrongPassword' && (await giphy(b)) === '', 'a wrong password opens nothing');
  await run(b, async () => (await import('/src/lib/vault/store.ts')).unlockVault('first-password-1'));
  check((await status(b)) === 'open' && (await giphy(b)) === 'giphy-key-A1' && (await mailboxes(b)) === 'mb-home', 'the password opens them, and the keys and mailboxes are there at once');

  // A change on one device reaches the other.
  await run(a, async () => (await import('/src/lib/settings.ts')).updateSettings({ giphyApiKey: 'giphy-key-A2' }));
  check(await waitFor('sent', () => row?.version === 2), 'a key changed on one device goes to the account within seconds', `version ${row?.version}`);
  await reloadOn(b);
  check(await waitFor('arrived', async () => (await giphy(b)) === 'giphy-key-A2'), 'and reaches the other device', await giphy(b));

  // Both devices add a mailbox at nearly the same time: both are kept everywhere.
  await run(a, (me) => {
    const s = JSON.parse(localStorage.getItem(`liferos.mail.v1.${me}`));
    s.accounts.push({ id: 'mb-shop', email: 'shop@example.com', password: 'p1' });
    localStorage.setItem(`liferos.mail.v1.${me}`, JSON.stringify(s));
  }, ME);
  await run(b, (me) => {
    const s = JSON.parse(localStorage.getItem(`liferos.mail.v1.${me}`));
    s.accounts.push({ id: 'mb-work', email: 'work@example.com', password: 'p2' });
    localStorage.setItem(`liferos.mail.v1.${me}`, JSON.stringify(s));
  }, ME);
  await sleep(6000);
  await reloadOn(a);
  await reloadOn(b);
  const both = await waitFor('joined', async () => (await mailboxes(a)) === 'mb-home,mb-shop,mb-work' && (await mailboxes(b)) === 'mb-home,mb-shop,mb-work', 20_000);
  check(both, 'two devices adding mailboxes at once both keep both', `${await mailboxes(a)} | ${await mailboxes(b)}`);

  // A new password: the keys are locked with it from now on.
  password = 'second-password-2';
  await run(a, async () => (await import('/src/lib/vault/store.ts')).relockVault(window.__client, 'second-password-2'));
  await run(b, async () => (await import('/src/lib/vault/store.ts')).lockHere());
  check((await status(b)) === 'locked' && (await giphy(b)) === 'giphy-key-A2', 'locking a device keeps its keys there, as before');
  const old = await run(b, async () => (await import('/src/lib/vault/store.ts')).unlockVault('first-password-1').then(() => 'opened', (e) => e.constructor.name));
  check(old === 'WrongPassword', 'after a password change, the old password no longer opens them');
  await run(b, async () => (await import('/src/lib/vault/store.ts')).unlockVault('second-password-2'));
  check((await status(b)) === 'open', '…and the new one does');

  // A device signing in for the first time opens them with the password it signed in with.
  const c = await device('new laptop');
  await run(c, async () => (await import('/src/lib/vault/store.ts')).openAfterSignIn(window.__client, 'second-password-2'));
  await run(c, async (me) => (await import('/src/lib/vault/store.ts')).connectVault(me, window.__client, false), ME);
  check((await status(c)) === 'open' && (await giphy(c)) === 'giphy-key-A2' && (await mailboxes(c)) === 'mb-home,mb-shop,mb-work', 'signing in on a new device brings every key at once');

  // The owner switches it off: everyone's online copy goes, every device keeps its keys.
  await run(a, async () => (await import('/src/lib/vault/store.ts')).setKeysOnline(false));
  await reloadOn(b);
  check(row === null && (await status(a)) === 'not-allowed', 'switching it off takes the keys out of the account');
  check(await waitFor('b', async () => (await status(b)) === 'not-allowed') && (await giphy(b)) === 'giphy-key-A2' && (await mailboxes(b)) === 'mb-home,mb-shop,mb-work', '…and each device keeps the keys it had');
  const keyGone = await run(b, () => new Promise((resolve) => {
    const open = indexedDB.open('liferos-vault', 1);
    open.onsuccess = () => {
      const r = open.result.transaction('keys').objectStore('keys').get('11111111-1111-1111-1111-111111111111');
      r.onsuccess = () => resolve(r.result === undefined);
    };
  }));
  check(keyGone, '…and forgets its key to a vault that’s gone');
  check(errors.length === 0, 'nothing threw on the pages', errors.join(' | '));
} finally {
  await browser.close();
  await server.close();
}
finish();

function atobNode(text) {
  try {
    return Buffer.from(text, 'base64').toString('latin1');
  } catch {
    return '';
  }
}
