// Checks the privacy rules in supabase/migrations on a real Postgres (PGlite, in-process, no Docker).
// Supabase's own pieces (auth.users, auth.uid(), storage) are stood in for with minimal copies.
// Run: node supabase/tests/crm-rls.test.mjs
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrations = fs.readdirSync(path.join(here, '..', 'migrations')).filter((f) => f.endsWith('.sql')).sort();
const db = new PGlite({ extensions: { pgcrypto } });

await db.exec(`
  create role authenticated nologin;
  create role anon nologin;
  create schema auth;
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create schema storage;
  create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
  create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text, name text);
  create function storage.foldername(name text) returns text[] language sql immutable as $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
  alter table storage.objects enable row level security;
  grant usage on schema auth, storage to authenticated;
  grant select, insert, update, delete on storage.objects to authenticated;
  -- Realtime's own table for who may join a channel (and a topic() that says which one), as Supabase has them.
  create schema realtime;
  create table realtime.messages (id bigserial primary key, topic text, extension text not null default 'broadcast');
  create function realtime.topic() returns text language sql stable as $$ select nullif(current_setting('realtime.topic', true), '') $$;
  grant usage on schema realtime to authenticated;
  grant select, insert on realtime.messages to authenticated;
  grant usage on sequence realtime.messages_id_seq to authenticated;
`);
for (const file of migrations) await db.exec(fs.readFileSync(path.join(here, '..', 'migrations', file), 'utf8'));

let passed = 0;
let failed = 0;
const ok = (name, condition, detail = '') => {
  if (condition) passed += 1;
  else failed += 1;
  console.log(`${condition ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`);
};
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const C = '00000000-0000-0000-0000-00000000000c';
const D = '00000000-0000-0000-0000-00000000000d';
const E = '00000000-0000-0000-0000-00000000000e';

async function as(uid, sql, params = []) {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`);
  }
}
async function fails(fn) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
}
const signUp = (id, email) => db.query('insert into auth.users (id, email) values ($1, $2)', [id, email]);
const space = (id, owner, members = []) => ({ id, name: 'S', ownerId: owner, members, statuses: {} });

// ---- People: the first account owns this LiferOS; then invites only, 20 at most ----
await signUp(A, 'a@example.com');
ok('the first account is created and becomes a person', (await db.query('select * from liferos_people')).rows.length === 1);
ok('an uninvited email is refused', /invite-only/.test((await fails(() => signUp(B, 'b@example.com'))) ?? ''));
await as(A, "insert into liferos_allowed_emails (email) values ('b@example.com'), ('c@example.com'), ('d@example.com'), ('e@example.com')");
await signUp(B, 'b@example.com');
await signUp(C, 'c@example.com');
await signUp(D, 'd@example.com');
ok('invited emails can sign up', (await db.query('select * from liferos_people')).rows.length === 4);
{
  // Sixteen more fill it to 20; the 21st is refused. They're taken out again (as the owner's database would), so E,
  // invited but never signed up, stays someone who isn't in this LiferOS for the rules below.
  const filler = (i) => `00000000-0000-0000-0001-${String(i).padStart(12, '0')}`;
  for (let i = 1; i <= 17; i += 1) await as(A, 'insert into liferos_allowed_emails (email) values ($1)', [`filler${i}@example.com`]);
  for (let i = 1; i <= 16; i += 1) await signUp(filler(i), `filler${i}@example.com`);
  ok('a LiferOS takes 20 people now', (await db.query('select * from liferos_people')).rows.length === 20);
  ok('a 21st person is refused', /20 people/.test((await fails(() => signUp(filler(17), 'filler17@example.com'))) ?? ''));
  await db.query("delete from auth.users where email like 'filler%'");
  await db.query("delete from liferos_allowed_emails where email like 'filler%'");
}
ok('only the owner manages invites', /row-level security/.test((await fails(() => as(B, "insert into liferos_allowed_emails (email) values ('x@example.com')"))) ?? ''));
ok('everyone here sees who else is here: name, picture, role and title', (await as(B, 'select id, name, avatar, picture, role, title, color from liferos_people')).rows.length === 4);
ok('but not the rest of anyone’s profile from the table', /permission denied/.test((await fails(() => as(B, 'select progress, email from liferos_people'))) ?? ''));

// ---- Profiles: everyone describes themselves; you change only your own profile ----
await as(B, "update liferos_people set name = 'Sam', role = 'Engineer', title = 'Systems engineer', color = 'amber', prefs = '{\"currency\":\"EUR\"}' where id = $1", [B]);
ok('you set your own name, role and title', (await as(B, 'select name, role, title from liferos_people_seen() where id = $1', [B])).rows[0]?.title === 'Systems engineer');
{
  // Profiles between members (20261208010000_liferos_profile_privacy.sql): who someone is, not their email or progress.
  const seenBy = async (who, of) => (await as(who, 'select * from liferos_people_seen() where id = $1', [of])).rows[0];
  const byC = await seenBy(C, B);
  ok('someone else sees a name, picture, role and title, and nothing more', byC?.name === 'Sam' && byC.title === 'Systems engineer' && byC.role === 'Engineer' && byC.email === '' && JSON.stringify(byC.prefs) === '{}' && JSON.stringify(byC.progress) === '{}' && byC.color === 'amber');
  const byOwner = await seenBy(A, B);
  ok('the owner also sees the email (invitations are matched by it), and nothing more', byOwner?.email === 'b@example.com' && JSON.stringify(byOwner.prefs) === '{}' && JSON.stringify(byOwner.progress) === '{}');
  ok('everyone is listed', (await as(C, 'select id from liferos_people_seen()')).rows.length === 4);
}
ok('you can’t change someone else’s profile', (await as(B, "update liferos_people set name = 'X' where id = $1 returning id", [A])).rows.length === 0);
ok('you can’t change when you joined (it decides the owner)', /permission denied/.test((await fails(() => as(B, "update liferos_people set created_at = '2000-01-01' where id = $1", [B]))) ?? ''));
ok('you can’t change your email here', /permission denied/.test((await fails(() => as(B, "update liferos_people set email = 'x@example.com' where id = $1", [B]))) ?? ''));
ok('nobody adds or removes people directly', /permission denied/.test((await fails(() => as(B, 'delete from liferos_people where id = $1', [B]))) ?? ''));
ok('a profile stays small', /liferos_people_sizes/.test((await fails(() => as(B, "update liferos_people set title = repeat('x', 500) where id = $1", [B]))) ?? ''));
await as(B, "update liferos_people set picture = 'data:image/webp;base64,UklGRg==' where id = $1", [B]);
ok('you add your own photo, and the others see it', (await as(A, 'select picture from liferos_people where id = $1', [B])).rows[0]?.picture.startsWith('data:image/webp'));
ok('you can’t change someone else’s photo', (await as(B, "update liferos_people set picture = '' where id = $1 returning id", [A])).rows.length === 0);
ok('a photo is a small picture, nothing else', /liferos_people_picture/.test((await fails(() => as(B, "update liferos_people set picture = 'data:image/webp;base64,' || repeat('A', 40001) where id = $1", [B]))) ?? '') && /liferos_people_picture/.test((await fails(() => as(B, "update liferos_people set picture = 'hello' where id = $1", [B]))) ?? ''));
ok('the first person is still the owner', (await db.query('select liferos_owner_id() as o')).rows[0]?.o === A);

// ---- Private until shared ----
await as(A, 'insert into crm_spaces (id, data) values ($1, $2)', ['s1', space('s1', A)]);
await as(A, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r1', 's1', { type: 'organization', name: 'Acme', domain: 'acme.example' }]);
ok('the owner sees their space and records', (await as(A, 'select * from crm_records')).rows.length === 1);
ok('someone else sees nothing of it', (await as(B, 'select * from crm_spaces')).rows.length === 0 && (await as(B, 'select * from crm_records')).rows.length === 0);
ok('someone else can’t add to it', /row-level security/.test((await fails(() => as(B, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r2', 's1', { type: 'deal', name: 'X' }]))) ?? ''));
ok('you can’t create a space in someone else’s name', /row-level security/.test((await fails(() => as(B, 'insert into crm_spaces (id, data) values ($1, $2)', ['s9', space('s9', A)]))) ?? ''));

// ---- Shared to view: see and comment, nothing else ----
await as(A, 'update crm_spaces set data = $2 where id = $1', ['s1', space('s1', A, [{ personId: B, role: 'viewer' }])]);
ok('a viewer sees the space and its records', (await as(B, 'select * from crm_records')).rows.length === 1);
ok('a viewer can’t add records', /row-level security/.test((await fails(() => as(B, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r3', 's1', { type: 'deal', name: 'X' }]))) ?? ''));
ok('a viewer can’t change records', (await as(B, "update crm_records set data = data || '{\"name\":\"Hacked\"}' where id = 'r1' returning id")).rows.length === 0);
await as(B, 'insert into crm_activities (id, space_id, record_id, actor_id, kind, data) values ($1, $2, $3, $4, $5, $6)', ['c1', 's1', 'r1', B, 'comment', { text: 'hi' }]);
ok('a viewer can comment', (await as(A, "select * from crm_activities where id = 'c1'")).rows.length === 1);
ok('a viewer can’t log changes', /row-level security/.test((await fails(() => as(B, 'insert into crm_activities (id, space_id, record_id, actor_id, kind, data) values ($1, $2, $3, $4, $5, $6)', ['c2', 's1', 'r1', B, 'changed', {}]))) ?? ''));
ok('nobody comments in someone else’s name', /row-level security/.test((await fails(() => as(B, 'insert into crm_activities (id, space_id, record_id, actor_id, kind, data) values ($1, $2, $3, $4, $5, $6)', ['c3', 's1', 'r1', A, 'comment', {}]))) ?? ''));
ok('the owner can’t edit your comment', (await as(A, "update crm_activities set data = '{\"text\":\"x\"}' where id = 'c1' returning id")).rows.length === 0);
ok('you can edit your own comment', (await as(B, "update crm_activities set data = '{\"text\":\"hello\"}' where id = 'c1' returning id")).rows.length === 1);
ok('a viewer can’t change the space', (await as(B, "update crm_spaces set data = jsonb_set(data, '{name}', '\"Mine\"') where id = 's1' returning id")).rows.length === 0);

// ---- Shared to edit ----
await as(A, 'update crm_spaces set data = $2 where id = $1', ['s1', space('s1', A, [{ personId: B, role: 'viewer' }, { personId: C, role: 'editor' }])]);
await as(C, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r4', 's1', { type: 'deal', name: 'Big deal' }]);
ok('an editor adds records', (await as(A, "select * from crm_records where id = 'r4'")).rows.length === 1);
ok('an editor can rename the space', (await as(C, "update crm_spaces set data = jsonb_set(data, '{name}', '\"Sales\"') where id = 's1' returning id")).rows.length === 1);
ok('an editor’s insert-or-update of the space is refused (the app uses an update)', /row-level security/.test((await fails(() => as(C, 'insert into crm_spaces (id, data) values ($1, $2) on conflict (id) do update set data = excluded.data', ['s1', { ...space('s1', A, [{ personId: B, role: 'viewer' }, { personId: C, role: 'editor' }]), name: 'Sales' }]))) ?? ''));
ok('an editor can’t share it further', /Only the owner/.test((await fails(() => as(C, 'update crm_spaces set data = $2 where id = $1', ['s1', { ...space('s1', A, [{ personId: B, role: 'viewer' }, { personId: C, role: 'editor' }, { personId: D, role: 'viewer' }]), name: 'Sales' }]))) ?? ''));
ok('nobody can take over a space', /owner can't be changed|row-level security/.test((await fails(() => as(A, 'update crm_spaces set data = $2 where id = $1', ['s1', space('s1', C, [])]))) ?? ''));
ok('only the owner deletes the space', (await as(C, "delete from crm_spaces where id = 's1' returning id")).rows.length === 0);

// ---- Emails on the timeline: one entry per email, put there by people who can edit, never changed in place ----
// What the app sends for an email entry: insert, and leave one that's already there alone.
const putEmail = (uid, id, data) => as(uid, 'insert into crm_activities (id, space_id, record_id, actor_id, kind, data) values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing', [id, 's1', 'r1', uid, 'email', data]);
await putEmail(C, 'e1', { kind: 'email', email: { messageId: '<m1@acme.example>', subject: 'Hello' } });
ok('an editor puts an email on a timeline', (await as(A, "select * from crm_activities where id = 'e1'")).rows.length === 1);
ok(
  'the same email from someone else is quietly left as it is',
  (await fails(() => putEmail(A, 'e1', { kind: 'email', email: { messageId: '<m1@acme.example>', subject: 'Hello' } }))) === null && (await as(A, "select actor_id from crm_activities where id = 'e1'")).rows[0]?.actor_id === C,
);
ok('a viewer can’t put emails on a timeline', /row-level security/.test((await fails(() => putEmail(B, 'e2', { kind: 'email', email: { messageId: '<m2@acme.example>' } }))) ?? ''));
ok('an email entry is never changed in place', (await as(C, "update crm_activities set data = '{}' where id = 'e1' returning id")).rows.length === 0);
ok('a viewer can’t take an email off', (await as(B, "delete from crm_activities where id = 'e1' returning id")).rows.length === 0);
ok('an editor takes an email off the timeline', (await as(A, "delete from crm_activities where id = 'e1' returning id")).rows.length === 1);
await putEmail(A, 'e1', { kind: 'email', email: { messageId: '<m1@acme.example>', removed: true } });
ok('…and the marker left in its place keeps it from coming back', (await as(C, "select data from crm_activities where id = 'e1'")).rows[0]?.data?.email?.removed === true);

// ---- Campaigns: everyone in the space sees them; editors make, change and delete them ----
const campaign = (id) => ({ id, spaceId: 's1', name: 'Spring offer', recipients: [] });
await as(C, 'insert into crm_campaigns (id, space_id, data) values ($1, $2, $3) on conflict (id) do update set data = excluded.data', ['k1', 's1', campaign('k1')]);
ok('an editor makes a campaign (insert-or-update, as the app saves it)', (await as(A, "select * from crm_campaigns where id = 'k1'")).rows.length === 1);
ok('a viewer sees it', (await as(B, 'select * from crm_campaigns')).rows.length === 1);
ok('a viewer can’t change it', (await as(B, "update crm_campaigns set data = data || '{\"name\":\"Mine\"}' where id = 'k1' returning id")).rows.length === 0);
ok('a viewer can’t make one', /row-level security/.test((await fails(() => as(B, 'insert into crm_campaigns (id, space_id, data) values ($1, $2, $3)', ['k2', 's1', campaign('k2')]))) ?? ''));
ok('outsiders see no campaigns', (await as(D, 'select * from crm_campaigns')).rows.length === 0);
ok('the owner changes it (results coming in)', (await as(A, "update crm_campaigns set data = data || '{\"status\":\"running\"}' where id = 'k1' returning id")).rows.length === 1);
ok('a viewer can’t delete it', (await as(B, "delete from crm_campaigns where id = 'k1' returning id")).rows.length === 0);

// ---- Chat between people: only a chat's members see it; each writes as themselves ----
const dm = 'dm-ab';
await as(A, 'insert into chat_threads (id, member_ids, created_by) values ($1, $2, $3) on conflict (id) do nothing', [dm, [A, B], A]);
ok('you start a chat with someone here', (await as(A, 'select * from chat_threads')).rows.length === 1);
ok('the same chat started again is quietly left as it is', (await fails(() => as(B, 'insert into chat_threads (id, member_ids, created_by) values ($1, $2, $3) on conflict (id) do nothing', [dm, [A, B], B]))) === null);
ok('you can’t start a chat you’re not in', /row-level security/.test((await fails(() => as(A, 'insert into chat_threads (id, member_ids, created_by) values ($1, $2, $3)', ['dm-bc', [B, C], A]))) ?? ''));
ok('nor with someone who isn’t in this LiferOS', /row-level security/.test((await fails(() => as(A, 'insert into chat_threads (id, member_ids, created_by) values ($1, $2, $3)', ['dm-ax', [A, E], A]))) ?? ''));
await as(A, 'insert into chat_messages (id, thread_id, author_id, body) values ($1, $2, $3, $4)', ['m1', dm, A, 'Hi Sam,   how are you?']);
ok('the other person sees the message', (await as(B, 'select body from chat_messages')).rows[0]?.body === 'Hi Sam,   how are you?');
ok('the chat shows its newest message', (await as(B, 'select last_preview, last_author_id from chat_threads')).rows[0]?.last_preview === 'Hi Sam, how are you?');
ok('someone else sees neither the chat nor its messages', (await as(C, 'select * from chat_threads')).rows.length === 0 && (await as(C, 'select * from chat_messages')).rows.length === 0);
ok('someone else can’t write in it', /row-level security/.test((await fails(() => as(C, 'insert into chat_messages (id, thread_id, author_id, body) values ($1, $2, $3, $4)', ['m2', dm, C, 'x']))) ?? ''));
ok('nobody writes as someone else', /row-level security/.test((await fails(() => as(B, 'insert into chat_messages (id, thread_id, author_id, body) values ($1, $2, $3, $4)', ['m3', dm, A, 'x']))) ?? ''));
ok('nobody changes the chat’s newest message by hand', /permission denied/.test((await fails(() => as(A, "update chat_threads set last_preview = 'x' where id = $1", [dm]))) ?? ''));
ok('you can’t delete the other person’s message', (await as(B, "delete from chat_messages where id = 'm1' returning id")).rows.length === 0);
ok('a message stays small', /chat_messages_body/.test((await fails(() => as(A, 'insert into chat_messages (id, thread_id, author_id, body) values ($1, $2, $3, $4)', ['m4', dm, A, 'x'.repeat(4001)]))) ?? ''));
await as(B, 'insert into chat_reads (thread_id, person_id) values ($1, $2) on conflict (thread_id, person_id) do update set read_at = now()', [dm, B]);
ok('you mark a chat read', (await as(B, 'select * from chat_reads')).rows.length === 1);
ok('only you see your read marks', (await as(A, 'select * from chat_reads')).rows.length === 0);
ok('you delete your own message', (await as(A, "delete from chat_messages where id = 'm1' returning id")).rows.length === 1);

// ---- Texts written in LiferOS for the person's own phone (20261210000000_liferos_phone_texts.sql) ----
await as(A, "insert into phone_texts (id, person_id, number, body) values ('ptext-aaaaaaaa', $1, '35699000000', 'On my way')", [A]);
ok('you write a text for your phone', (await as(A, 'select status from phone_texts')).rows[0]?.status === 'waiting');
ok('only you see your texts', (await as(B, 'select * from phone_texts')).rows.length === 0);
ok('nobody writes a text for someone else’s phone', /row-level security/.test((await fails(() => as(B, "insert into phone_texts (id, person_id, number, body) values ('ptext-bbbbbbbb', $1, '35699000000', 'x')", [A]))) ?? ''));
ok('a text starts as waiting', /row-level security/.test((await fails(() => as(A, "insert into phone_texts (id, person_id, number, body, status) values ('ptext-cccccccc', $1, '35699000000', 'x', 'sent')", [A]))) ?? ''));
ok('a text’s id is made the way LiferOS makes it', /phone_texts_id/.test((await fails(() => as(A, "insert into phone_texts (id, person_id, number, body) values ('out-1', $1, '35699000000', 'x')", [A]))) ?? ''));
ok('nobody changes someone else’s text', (await as(B, "update phone_texts set status = 'sent' where id = 'ptext-aaaaaaaa' returning id")).rows.length === 0);
await as(A, "update phone_texts set status = 'sent' where id = 'ptext-aaaaaaaa'");
ok('your phone marks it sent, and when', (await as(A, "select sent_at from phone_texts where id = 'ptext-aaaaaaaa'")).rows[0]?.sent_at !== null);
await as(A, "insert into phone_devices (person_id, device_id, name) values ($1, 'phone-1', 'Pixel')", [A]);
ok('your phone says it’s there, and only you see it', (await as(A, 'select * from phone_devices')).rows.length === 1 && (await as(B, 'select * from phone_devices')).rows.length === 0);
ok('nobody says a phone is someone else’s', /row-level security/.test((await fails(() => as(B, "insert into phone_devices (person_id, device_id, name) values ($1, 'phone-2', 'x')", [A]))) ?? ''));

// ---- Keys that follow each person's account (20261229000000_liferos_key_vault.sql) ----
{
  const lock = { v: 1, kdf: 'PBKDF2-SHA256', rounds: 600000, salt: 'AAAAAAAAAAAAAAAAAAAAAA==', iv: 'AAAAAAAAAAAAAAAA', key: 'A'.repeat(64) };
  const put = (uid, owner, { data = 'c2VhbGVk', withLock = lock } = {}) =>
    as(uid, "insert into liferos_vaults (person_id, vault_id, lock, iv, data) values ($1, 'vault-aaaaaaaaaaaaaaaa', $2, 'AAAAAAAAAAAAAAAA', $3)", [owner, JSON.stringify(withLock), data]);
  ok('the switch starts off', (await as(A, 'select keys_online from liferos_options')).rows[0]?.keys_online === false);
  ok('people in LiferOS can read the switch', (await as(B, 'select keys_online from liferos_options')).rows.length === 1);
  ok('nobody keeps keys online while it’s off', /row-level security/.test((await fails(() => put(A, A))) ?? ''));
  ok('only the owner turns it on', /Only the owner/.test((await fails(() => as(B, 'select liferos_set_keys_online(true)'))) ?? ''));
  ok('nobody changes the switch by hand', /permission denied/.test((await fails(() => as(A, 'update liferos_options set keys_online = true'))) ?? ''));
  await as(A, 'select liferos_set_keys_online(true)');
  ok('the owner turns it on, for everyone', (await as(B, 'select keys_online from liferos_options')).rows[0]?.keys_online === true);
  ok('nobody makes a vault for someone else', /row-level security/.test((await fails(() => put(B, A))) ?? ''));
  ok('what isn’t sealed text is refused', /liferos_vaults_sealed/.test((await fails(() => put(A, A, { data: '{"giphyApiKey":"plain"}' }))) ?? ''));
  ok('a lock made with fewer rounds is refused', /liferos_vaults_lock/.test((await fails(() => put(A, A, { withLock: { ...lock, rounds: 1000 } }))) ?? ''));
  ok('a lock that isn’t a sealed key is refused', /liferos_vaults_lock/.test((await fails(() => put(A, A, { withLock: { ...lock, key: 'my password' } }))) ?? ''));
  await put(A, A);
  await put(B, B);
  ok('each person sees only their own vault', (await as(A, 'select person_id from liferos_vaults')).rows.map((r) => r.person_id).join() === A && (await as(B, 'select person_id from liferos_vaults')).rows.map((r) => r.person_id).join() === B);
  ok('the owner can’t read anyone else’s vault either', (await as(A, 'select * from liferos_vaults where person_id = $1', [B])).rows.length === 0);
  ok('nobody changes someone else’s vault', (await as(B, "update liferos_vaults set data = 'eA==', version = 2 where person_id = $1 returning person_id", [A])).rows.length === 0);
  ok('a save names the version it replaces', (await as(A, "update liferos_vaults set data = 'bmV3', version = 2 where version = 1 returning version")).rows[0]?.version === 2);
  ok('…so a second device saving over it at once is refused', /liferos_vault_stale/.test((await fails(() => as(A, "update liferos_vaults set data = 'b2xk', version = 2"))) ?? ''));
  await as(A, 'select liferos_set_keys_online(false)');
  ok('turning it off takes every vault out', Number((await db.query('select count(*)::int as n from liferos_vaults')).rows[0].n) === 0);
  await as(A, 'select liferos_set_keys_online(true)');
  await put(A, A);
  ok('you take your own vault out', (await as(A, 'delete from liferos_vaults returning person_id')).rows.length === 1);
}

// ---- One row per real thing ----
ok('the same company twice is refused', /unique|duplicate/.test((await fails(() => as(A, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r5', 's1', { type: 'organization', name: 'Acme again', domain: 'ACME.example' }]))) ?? ''));
await as(A, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r6', 's1', { type: 'lead', firstName: 'Mia', email: 'mia@acme.example' }]);
await as(A, 'insert into crm_records (id, space_id, data) values ($1, $2, $3)', ['r7', 's1', { type: 'contact', firstName: 'Mia', email: 'mia@acme.example' }]);
ok('a lead and the contact made from it may share an email', (await as(A, "select * from crm_records where id in ('r6','r7')")).rows.length === 2);

// ---- Notifications ----
ok('you can’t notify someone outside the space', /row-level security/.test((await fails(() => as(A, 'insert into crm_notifications (id, space_id, person_id, data) values ($1, $2, $3, $4)', ['n0', 's1', D, {}]))) ?? ''));
await as(A, 'insert into crm_notifications (id, space_id, person_id, data) values ($1, $2, $3, $4)', ['n1', 's1', B, { text: 'mentioned you' }]);
ok('the person notified sees it', (await as(B, 'select * from crm_notifications')).rows.length === 1);
ok('nobody else does', (await as(A, 'select * from crm_notifications')).rows.length === 0 && (await as(C, 'select * from crm_notifications')).rows.length === 0);
// What the app sends: "insert or update" needs read access to the new row, which a
// notification for someone else never gives, so the app sends those as plain inserts.
ok(
  'an insert-or-update notification for someone else is refused (the app uses a plain insert)',
  /row-level security/.test((await fails(() => as(A, 'insert into crm_notifications (id, space_id, person_id, data) values ($1, $2, $3, $4) on conflict (id) do update set data = excluded.data', ['n2', 's1', B, {}]))) ?? ''),
);
await as(B, 'insert into crm_notifications (id, space_id, person_id, data) values ($1, $2, $3, $4) on conflict (id) do update set data = excluded.data', ['n1', 's1', B, { text: 'mentioned you', readAt: 'now' }]);
ok('your own notification can be marked read with insert-or-update', (await as(B, "select data->>'readAt' as r from crm_notifications where id = 'n1'")).rows[0]?.r === 'now');

// ---- Saved views ----
await as(B, 'insert into crm_views (id, space_id, owner_id, shared, data) values ($1, $2, $3, $4, $5)', ['v1', 's1', B, false, {}]);
ok('your private view is yours alone', (await as(A, 'select * from crm_views')).rows.length === 0 && (await as(B, 'select * from crm_views')).rows.length === 1);
await as(A, 'insert into crm_views (id, space_id, owner_id, shared, data) values ($1, $2, $3, $4, $5)', ['v2', 's1', A, true, {}]);
ok('a view shared with the space is seen by its members only', (await as(B, "select id from crm_views where id = 'v2'")).rows.length === 1 && (await as(D, "select id from crm_views where id = 'v2'")).rows.length === 0);
ok('nobody changes or deletes someone else’s view', (await as(B, "update crm_views set shared = false where id = 'v2' returning id")).rows.length === 0 && (await as(C, "delete from crm_views where id = 'v2' returning id")).rows.length === 0);
ok('you change and delete your own view', (await as(B, "update crm_views set shared = true where id = 'v1' returning id")).rows.length === 1 && (await as(B, "delete from crm_views where id = 'v1' returning id")).rows.length === 1);
ok('no views in a space you can’t see', /row-level security/.test((await fails(() => as(D, 'insert into crm_views (id, space_id, owner_id, shared, data) values ($1, $2, $3, $4, $5)', ['v3', 's1', D, false, {}]))) ?? ''));

// ---- Files ----
ok('a viewer can’t upload', /row-level security/.test((await fails(() => as(B, "insert into storage.objects (bucket_id, name) values ('crm-files', 's1/f1')"))) ?? ''));
await as(C, "insert into storage.objects (bucket_id, name) values ('crm-files', 's1/f1')");
ok('an editor uploads, a viewer can open it', (await as(B, "select * from storage.objects where name = 's1/f1'")).rows.length === 1);
ok('outsiders can’t see files', (await as(D, "select * from storage.objects where name = 's1/f1'")).rows.length === 0);

// ---- Social outbox: pictures waiting for Instagram, in the person's own folder only ----
ok('the outbox is a public bucket (Instagram has to fetch from it) with a size limit', (await db.query("select public, file_size_limit from storage.buckets where id = 'social-outbox'")).rows[0]?.public === true && Number((await db.query("select file_size_limit from storage.buckets where id = 'social-outbox'")).rows[0]?.file_size_limit) === 8388608);
await as(A, `insert into storage.objects (bucket_id, name) values ('social-outbox', '${A}/pic1.jpg')`);
ok('you add a picture to your own folder', (await as(A, `select * from storage.objects where name = '${A}/pic1.jpg'`)).rows.length === 1);
ok('you can’t add to someone else’s folder', /row-level security/.test((await fails(() => as(B, `insert into storage.objects (bucket_id, name) values ('social-outbox', '${A}/pic2.jpg')`))) ?? ''));
ok('you can’t add outside any folder', /row-level security/.test((await fails(() => as(A, "insert into storage.objects (bucket_id, name) values ('social-outbox', 'loose.jpg')"))) ?? ''));
ok('you can’t list someone else’s pictures', (await as(B, `select * from storage.objects where name = '${A}/pic1.jpg'`)).rows.length === 0);
ok('you can’t delete someone else’s picture', (await as(B, `delete from storage.objects where name = '${A}/pic1.jpg' returning id`)).rows.length === 0);
ok('you delete your own', (await as(A, `delete from storage.objects where name = '${A}/pic1.jpg' returning id`)).rows.length === 1);

// ---- Leaving ----
await as(B, "select crm_leave_space('s1')");
ok('a viewer can leave; the space is gone for them', (await as(B, 'select * from crm_spaces')).rows.length === 0);
ok('…and still there for its owner and editor', (await as(A, 'select * from crm_spaces')).rows.length === 1 && (await as(C, 'select * from crm_spaces')).rows.length === 1);

// ---- Workspace: pages, boards and progress, private until shared ----
const page = (owner, sharedWith = [], extra = {}) => ({ id: 'p1', title: 'Plan', ownerId: owner, sharedWith, ...extra });
await as(A, 'insert into ws_documents (id, data) values ($1, $2)', ['p1', page(A)]);
ok('your page is yours alone', (await as(A, 'select * from ws_documents')).rows.length === 1 && (await as(B, 'select * from ws_documents')).rows.length === 0);
ok('nobody makes a page in someone else’s name', /row-level security/.test((await fails(() => as(B, 'insert into ws_documents (id, data) values ($1, $2)', ['p2', page(A)]))) ?? ''));
await as(A, 'update ws_documents set data = $2 where id = $1', ['p1', page(A, [{ personId: B, role: 'viewer' }, { personId: C, role: 'editor' }])]);
ok('a page shared to view: seen, not changed', (await as(B, 'select * from ws_documents')).rows.length === 1 && (await as(B, "update ws_documents set data = data || '{\"title\":\"X\"}' where id = 'p1' returning id")).rows.length === 0);
// Insert-or-update needs the insert rule too (yours only), so the app saves someone else's page with a plain update.
ok('an editor’s insert-or-update is refused (the app uses an update)', /row-level security/.test((await fails(() => as(C, 'insert into ws_documents (id, data) values ($1, $2) on conflict (id) do update set data = excluded.data', ['p1', page(A, [{ personId: B, role: 'viewer' }, { personId: C, role: 'editor' }], { title: 'Plan v2' })]))) ?? ''));
await as(C, 'update ws_documents set data = $2 where id = $1', ['p1', page(A, [{ personId: B, role: 'viewer' }, { personId: C, role: 'editor' }], { title: 'Plan v2' })]);
ok('an editor changes it (the way the app saves)', (await as(A, "select data->>'title' as t from ws_documents where id = 'p1'")).rows[0]?.t === 'Plan v2');

// ---- Editing a page together: its private Realtime channel is for the owner and the editors ----
{
  await db.exec("insert into realtime.messages (topic) values ('page:p1'), ('page:nope'), ('chat:p1')");
  const inRoom = async (uid, topic) => {
    await db.exec(`select set_config('realtime.topic', '${topic}', false)`);
    return (await as(uid, 'select count(*)::int as n from realtime.messages')).rows[0].n > 0;
  };
  const speaks = async (uid, topic) => {
    await db.exec(`select set_config('realtime.topic', '${topic}', false)`);
    return (await fails(() => as(uid, "insert into realtime.messages (topic) values ('x')"))) === null;
  };
  ok('the owner joins their page’s room', await inRoom(A, 'page:p1'));
  ok('someone it’s shared with to edit joins it', await inRoom(C, 'page:p1'));
  ok('someone it’s shared with to view only doesn’t (they follow the saved page)', !(await inRoom(B, 'page:p1')));
  ok('someone it isn’t shared with doesn’t', !(await inRoom(D, 'page:p1')));
  ok('a room for a page that isn’t there is refused', !(await inRoom(A, 'page:nope')));
  ok('and a channel that isn’t a page’s room', !(await inRoom(A, 'chat:p1')));
  ok('the owner and an editor speak in the room', (await speaks(A, 'page:p1')) && (await speaks(C, 'page:p1')));
  ok('a viewer and a stranger don’t', !(await speaks(B, 'page:p1')) && !(await speaks(D, 'page:p1')));
  await db.exec("select set_config('realtime.topic', '', false); delete from realtime.messages");
}
ok('an editor can’t share it further', /Only the owner/.test((await fails(() => as(C, 'update ws_documents set data = $2 where id = $1', ['p1', page(A, [{ personId: B, role: 'editor' }, { personId: C, role: 'editor' }])]))) ?? ''));
ok('nobody takes a page over', /owns a page|row-level security/.test((await fails(() => as(A, 'update ws_documents set data = $2 where id = $1', ['p1', page(C)]))) ?? ''));
ok('only the owner deletes a page', (await as(C, "delete from ws_documents where id = 'p1' returning id")).rows.length === 0);
ok('outsiders see nothing', (await as(D, 'select * from ws_documents')).rows.length === 0);
const sharedWith = async () => ((await as(A, "select data->'sharedWith' as s from ws_documents where id = 'p1'")).rows[0]?.s ?? []).map((s) => `${s.personId}:${s.role}`).join(' ');
await db.exec('set role anon');
const anonLeave = await fails(() => db.query("select ws_leave('ws_documents', 'p1')"));
await db.exec('reset role');
ok('signed-out visitors can’t call ws_leave', /permission denied/.test(anonLeave ?? ''));
await as(D, "select ws_leave('ws_documents', 'p1')");
ok('leaving a page you aren’t on changes nothing', (await sharedWith()) === `${B}:viewer ${C}:editor`);
await as(B, "select ws_leave('ws_documents', 'p1')");
ok('a viewer can leave a page; it’s gone from their list', (await as(B, 'select * from ws_documents')).rows.length === 0);
ok('…and the owner keeps it, without them', (await sharedWith()) === `${C}:editor`);
ok('an editor still can’t take someone else off', /Only the owner/.test((await fails(() => as(C, 'update ws_documents set data = $2 where id = $1', ['p1', page(A, [], { title: 'Plan v2' })]))) ?? ''));
ok('a page stays a sensible size', /ws_documents_size/.test((await fails(() => as(A, 'insert into ws_documents (id, data) values ($1, $2)', ['p3', page(A, [], { id: 'p3', content: 'x'.repeat(6_000_000) + Math.random() })]))) ?? ''));

const board = (owner, isShared, collaborators) => ({ id: 'b1', title: 'Board', ownerId: owner, isShared, collaborators });
await as(A, 'insert into ws_boards (id, data) values ($1, $2)', ['b1', board(A, false, [{ id: A, role: 'admin' }, { id: 'sample-teammate', role: 'editor' }])]);
ok('a private board is the owner’s alone (a sample teammate is fine)', (await as(B, 'select * from ws_boards')).rows.length === 0 && (await as(A, 'select * from ws_boards')).rows.length === 1);
await as(A, 'update ws_boards set data = $2 where id = $1', ['b1', board(A, true, [{ id: A, role: 'admin' }, { id: B, role: 'viewer' }, { id: C, role: 'admin' }])]);
ok('a shared board: a viewer sees it but can’t change it', (await as(B, 'select * from ws_boards')).rows.length === 1 && (await as(B, "update ws_boards set data = data || '{\"title\":\"X\"}' where id = 'b1' returning id")).rows.length === 0);
await as(C, 'update ws_boards set data = $2 where id = $1', ['b1', board(A, true, [{ id: A, role: 'admin' }, { id: B, role: 'viewer' }, { id: C, role: 'admin' }, { id: D, role: 'editor' }])]);
ok('a board admin can add people', (await as(D, 'select * from ws_boards')).rows.length === 1);
ok('a board editor can’t change who’s in', /owner and admins/.test((await fails(() => as(D, 'update ws_boards set data = $2 where id = $1', ['b1', board(A, true, [{ id: A, role: 'admin' }, { id: D, role: 'admin' }])]))) ?? ''));
await as(B, "select ws_leave('ws_boards', 'b1')");
ok('a board viewer can leave; the owner keeps the board', (await as(B, 'select * from ws_boards')).rows.length === 0 && (await as(A, "select data->'collaborators' as c from ws_boards")).rows[0]?.c.every((c) => c.id !== B));

await as(B, "insert into ws_progress (person_id, data) values ($1, '{\"solvedIds\":[\"c1\"]}') on conflict (person_id) do update set data = excluded.data", [B]);
ok('Academy progress is your own', (await as(B, 'select * from ws_progress')).rows.length === 1 && (await as(A, 'select * from ws_progress')).rows.length === 0);
ok('nobody writes someone else’s progress', /row-level security/.test((await fails(() => as(A, "insert into ws_progress (person_id, data) values ($1, '{}')", [B]))) ?? ''));

// ---- The Temple: each person's record, private, merged so devices never overwrite each other ----
const entry = (label, xp) => ({ kind: 'card-done', label, at: '2026-10-12T09:00:00Z', xp });
const record = (uid, day, add = {}, replace = {}, remove = []) =>
  as(uid, 'select temple_record($1::date, $2::jsonb, $3::jsonb, $4::text[]) as entries', [day, add, replace, remove]).then((r) => r.rows[0].entries);
let day = await record(B, '2026-10-12', { 'board:b1:c1': entry('Finished “Plan”', { 'dexterity.milestones': 25 }) });
ok('you add to your own day', Object.keys(day).join() === 'board:b1:c1');
day = await record(B, '2026-10-12', { 'board:b1:c1': entry('Changed', { 'dexterity.milestones': 99 }), 'academy:p1': entry('Solved', { 'knowledge.academy': 20 }) });
ok('an entry already there stays as it was; new ones join it', day['board:b1:c1'].label === 'Finished “Plan”' && Boolean(day['academy:p1']));
day = await record(B, '2026-10-12', {}, { 'pages:d1:x': { ...entry('Wrote 40 words', { 'dexterity.output': 4 }), kind: 'words', amount: 40 } });
day = await record(B, '2026-10-12', {}, { 'pages:d1:x': { ...entry('Wrote 90 words', { 'dexterity.output': 9 }), kind: 'words', amount: 90 } });
ok('words written are counted up through the day (replaced)', day['pages:d1:x'].amount === 90);
day = await record(B, '2026-10-12', {}, {}, ['academy:p1']);
ok('an entry can be taken out (a habit unticked)', !day['academy:p1'] && Boolean(day['board:b1:c1']));
ok('your Temple is yours alone', (await as(A, 'select * from temple_days')).rows.length === 0 && (await as(B, 'select * from temple_days')).rows.length === 1);
ok('nobody writes a day in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into temple_days (person_id, day, entries) values ($1, '2026-10-12', '{}')", [B]))) ?? ''));
ok('nobody changes someone else’s day', (await as(A, "update temple_days set entries = '{}' where person_id = $1 returning day", [B])).rows.length === 0);
await db.exec('set role anon');
const anonRecord = await fails(() => db.query("select temple_record('2026-10-12'::date, '{}'::jsonb, '{}'::jsonb, '{}'::text[])"));
await db.exec('reset role');
ok('signed-out visitors can’t record anything', /permission denied/.test(anonRecord ?? ''));
ok('a day stays a sensible size', /temple_days_size/.test((await fails(() => record(B, '2026-10-11', { big: entry('x'.repeat(70_000) + Math.random(), {}) }))) ?? ''));

await as(B, "insert into temple_items (id, kind, data) values ('quest-1', 'quest', '{\"title\":\"Run\"}')");
ok('quests and habits are yours alone', (await as(B, 'select * from temple_items')).rows.length === 1 && (await as(A, 'select * from temple_items')).rows.length === 0);
ok('nobody adds a quest in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into temple_items (id, person_id, kind, data) values ('quest-2', $1, 'quest', '{}')", [B]))) ?? ''));
ok('only quests, habits and things to avoid', /violates check constraint/.test((await fails(() => as(B, "insert into temple_items (id, kind, data) values ('x', 'other', '{}')"))) ?? ''));

const saveTotals = (uid, data, expected) => as(uid, 'select temple_save_totals($1::jsonb, $2) as saved', [data, expected]).then((r) => r.rows[0].saved);
ok('totals are saved the first time', (await saveTotals(B, { closedThrough: '2026-07-01' }, 0)) === true);
ok('…and refused when another device saved first', (await saveTotals(B, { closedThrough: '2026-07-02' }, 0)) === false);
ok('…and saved again from the version it read', (await saveTotals(B, { closedThrough: '2026-07-03' }, 1)) === true && (await as(B, 'select version from temple_totals')).rows[0].version === 2);
ok('totals are yours alone', (await as(A, 'select * from temple_totals')).rows.length === 0);

// ---- The Temple's tools: the journal and flashcards, private; goals, decks and rituals as items ----
await as(B, "insert into temple_journal (day, data) values ('2026-10-12', '{\"text\":\"Dear diary\"}') on conflict (person_id, day) do update set data = excluded.data");
await as(B, "insert into temple_journal (day, data) values ('2026-10-12', '{\"text\":\"Dear diary, again\"}') on conflict (person_id, day) do update set data = excluded.data");
ok('your journal page saves, and saves again', (await as(B, "select data->>'text' as t from temple_journal")).rows[0]?.t === 'Dear diary, again');
ok('nobody else can read your journal', (await as(A, 'select * from temple_journal')).rows.length === 0);
ok('nobody writes in someone else’s journal', /row-level security/.test((await fails(() => as(A, "insert into temple_journal (person_id, day, data) values ($1, '2026-10-13', '{}')", [B]))) ?? ''));
ok('a journal day stays a sensible size', /temple_journal_size/.test((await fails(() => as(B, "insert into temple_journal (day, data) values ('2026-10-11', $1)", [{ text: 'x'.repeat(70_000) + Math.random() }]))) ?? ''));
// Health from the phone: each day's totals only, private to its person.
await as(B, "insert into temple_health (day, data) values ('2026-10-19', '{\"steps\":8400}') on conflict (person_id, day) do update set data = excluded.data");
await as(B, "insert into temple_health (day, data) values ('2026-10-19', '{\"steps\":9100}') on conflict (person_id, day) do update set data = excluded.data");
ok('your day’s health totals save, and save again', (await as(B, "select (data->>'steps')::int as s from temple_health")).rows[0]?.s === 9100);
ok('nobody else can read your health', (await as(A, 'select * from temple_health')).rows.length === 0);
ok('nobody writes someone else’s health', /row-level security/.test((await fails(() => as(A, "insert into temple_health (person_id, day, data) values ($1, '2026-10-18', '{}')", [B]))) ?? ''));
await as(B, `insert into temple_items (id, kind, data) values ('body-${B}', 'body', '{"heightCm":180,"weightKg":82,"sex":"male","birthYear":1990}')`);
ok('your body (height, weight, sex, birth year) is a Temple item, yours alone', (await as(B, "select * from temple_items where kind = 'body'")).rows.length === 1 && (await as(A, "select * from temple_items where kind = 'body'")).rows.length === 0);
ok('a day’s health is only its totals (small)', /temple_health_size/.test((await fails(() => as(B, "insert into temple_health (day, data) values ('2026-10-17', $1)", [{ hourly: 'x'.repeat(6000) + Math.random() }]))) ?? ''));
await as(B, "insert into temple_cards (id, deck_id, data) values ('card-1', 'deck-1', '{\"front\":\"hola\",\"back\":\"hello\"}')");
ok('your flashcards are yours alone', (await as(B, 'select * from temple_cards')).rows.length === 1 && (await as(A, 'select * from temple_cards')).rows.length === 0);
ok('nobody adds cards in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into temple_cards (id, person_id, deck_id, data) values ('card-2', $1, 'deck-1', '{}')", [B]))) ?? ''));
ok('nobody deletes someone else’s cards', (await as(A, "delete from temple_cards where id = 'card-1' returning id")).rows.length === 0);
for (const kind of ['goal', 'deck', 'ritual']) await as(B, `insert into temple_items (id, kind, data) values ('${kind}-1', '${kind}', '{}')`);
ok('goals, decks and favourite rituals are Temple items', (await as(B, "select count(*)::int as n from temple_items where kind in ('goal', 'deck', 'ritual')")).rows[0].n === 3);

// ---- Training: routines, own exercises and settings as items; workouts one row each, private ----
for (const kind of ['routine', 'exercise', 'training']) await as(B, `insert into temple_items (id, kind, data) values ('${kind}-1', '${kind}', '{}')`);
ok('routines, own exercises and training settings are Temple items, yours alone', (await as(B, "select count(*)::int as n from temple_items where kind in ('routine', 'exercise', 'training')")).rows[0].n === 3 && (await as(A, "select * from temple_items where kind in ('routine', 'exercise', 'training')")).rows.length === 0);
await as(B, "insert into temple_workouts (id, day, data) values ('workout-1', '2026-11-18', '{\"title\":\"Push\"}')");
await as(B, "insert into temple_workouts (id, day, data) values ('workout-1', '2026-11-18', '{\"title\":\"Push day\"}') on conflict (id) do update set data = excluded.data");
ok('your workout saves, and saves again (the same id once)', (await as(B, "select count(*)::int as n, max(data->>'title') as t from temple_workouts")).rows[0].t === 'Push day' && (await as(B, 'select count(*)::int as n from temple_workouts')).rows[0].n === 1);
ok('nobody else can read your workouts', (await as(A, 'select * from temple_workouts')).rows.length === 0);
ok('nobody writes a workout in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into temple_workouts (id, person_id, day, data) values ('workout-2', $1, '2026-11-18', '{}')", [B]))) ?? ''));
ok('nobody changes or deletes someone else’s workout', (await as(A, "update temple_workouts set data = '{}' where id = 'workout-1' returning id")).rows.length === 0 && (await as(A, "delete from temple_workouts where id = 'workout-1' returning id")).rows.length === 0);
ok('a workout stays a sensible size', /temple_workouts_size/.test((await fails(() => as(B, "insert into temple_workouts (id, day, data) values ('workout-3', '2026-11-17', $1)", [{ notes: 'x'.repeat(70_000) + Math.random() }]))) ?? ''));
ok('your own workout can be deleted', (await as(B, "delete from temple_workouts where id = 'workout-1' returning id")).rows.length === 1);
await as(B, "insert into temple_workouts (id, day, data) values ('workout-4', '2026-11-18', '{}')");

// ---- Food: settings and meal plans as items; meals one row each, private ----
for (const kind of ['food', 'mealplan']) await as(B, `insert into temple_items (id, kind, data) values ('${kind}-1', '${kind}', '{}')`);
ok('food settings and meal plans are Temple items, yours alone', (await as(B, "select count(*)::int as n from temple_items where kind in ('food', 'mealplan')")).rows[0].n === 2 && (await as(A, "select * from temple_items where kind in ('food', 'mealplan')")).rows.length === 0);
await as(B, "insert into temple_meals (id, day, data) values ('meal-1', '2026-11-19', '{\"title\":\"Porridge\"}')");
await as(B, "insert into temple_meals (id, day, data) values ('meal-1', '2026-11-19', '{\"title\":\"Porridge and berries\"}') on conflict (id) do update set data = excluded.data");
ok('your meal saves, and saves again (the same id once)', (await as(B, "select count(*)::int as n, max(data->>'title') as t from temple_meals")).rows[0].t === 'Porridge and berries' && (await as(B, 'select count(*)::int as n from temple_meals')).rows[0].n === 1);
ok('nobody else can read your meals', (await as(A, 'select * from temple_meals')).rows.length === 0);
ok('nobody writes a meal in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into temple_meals (id, person_id, day, data) values ('meal-2', $1, '2026-11-19', '{}')", [B]))) ?? ''));
ok('nobody changes or deletes someone else’s meal', (await as(A, "update temple_meals set data = '{}' where id = 'meal-1' returning id")).rows.length === 0 && (await as(A, "delete from temple_meals where id = 'meal-1' returning id")).rows.length === 0);
ok('a meal stays a sensible size (no photos in it)', /temple_meals_size/.test((await fails(() => as(B, "insert into temple_meals (id, day, data) values ('meal-3', '2026-11-19', $1)", [{ note: 'x'.repeat(20_000) + Math.random() }]))) ?? ''));

// ---- Activities: gear as items, each route one row, private ----
await as(B, "insert into temple_items (id, kind, data) values ('gear-1', 'gear', '{}')");
ok('shoes and bikes are Temple items, yours alone', (await as(B, "select count(*)::int as n from temple_items where kind = 'gear'")).rows[0].n === 1 && (await as(A, "select * from temple_items where kind = 'gear'")).rows.length === 0);
await as(B, "insert into temple_tracks (id, started_at, data) values ('workout-run-1', '2026-12-05T07:00:00Z', '{\"v\":1}')");
await as(B, "insert into temple_tracks (id, started_at, data) values ('workout-run-1', '2026-12-05T07:00:00Z', '{\"v\":1,\"n\":2}') on conflict (id) do update set data = excluded.data");
ok('your route saves, and saves again (the same id once)', (await as(B, "select count(*)::int as n, max(data->>'n') as k from temple_tracks")).rows[0].k === '2' && (await as(B, 'select count(*)::int as n from temple_tracks')).rows[0].n === 1);
ok('nobody else can read your routes', (await as(A, 'select * from temple_tracks')).rows.length === 0);
ok('nobody writes a route in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into temple_tracks (id, person_id, started_at, data) values ('workout-run-2', $1, now(), '{}')", [B]))) ?? ''));
ok('nobody changes or deletes someone else’s route', (await as(A, "update temple_tracks set data = '{}' where id = 'workout-run-1' returning id")).rows.length === 0 && (await as(A, "delete from temple_tracks where id = 'workout-run-1' returning id")).rows.length === 0);
ok('a route stays a sensible size', /temple_tracks_size/.test((await fails(() => as(B, "insert into temple_tracks (id, started_at, data) values ('workout-run-3', now(), $1)", [{ t: Array.from({ length: 600_000 }, () => Math.random().toString(36)).join('') }]))) ?? ''));

// ---- Sharing runs: crossed paths compared by the database, nobody reading anyone's marks; the shared heatmap ----
const minute = Math.floor(Date.now() / 60_000);
const publish = (who, activity, marks) => as(who, 'select activity_marks_publish($1, $2::jsonb) as n', [activity, JSON.stringify(marks)]);
ok('crossed paths need sharing switched on', /switched off/.test((await fails(() => publish(B, 'workout-b1', [[minute, 55, 100, 200]]))) ?? ''));
await as(B, 'insert into activity_sharing (crossed, heatmap) values (true, true)');
await as(C, 'insert into activity_sharing (crossed, heatmap) values (true, false)');
await as(D, 'insert into activity_sharing (crossed, heatmap) values (false, false)');
ok('everyone sees who shares, and only their own row changes', (await as(D, 'select * from activity_sharing')).rows.length === 3 && (await as(D, 'update activity_sharing set crossed = true where person_id = $1 returning 1', [B])).rows.length === 0);
ok('your marks are kept (meeting nobody yet)', (await publish(B, 'workout-b1', [[minute, 55, 100, 200], [minute + 1, 55, 101, 200]])).rows[0].n === 0);
ok('nobody else can read your marks', (await as(C, 'select * from activity_marks')).rows.length === 0 && (await as(B, 'select * from activity_marks')).rows.length === 2);
ok('nobody writes marks but through publishing', /permission denied|row-level security/.test((await fails(() => as(C, "insert into activity_marks (activity_id, minute, band, ix, iy) values ('x', 1, 55, 1, 1)"))) ?? ''));
ok('passing a minute and a square apart is crossing paths', (await publish(C, 'workout-c1', [[minute + 2, 55, 102, 201]])).rows[0].n === 1);
const bCross = (await as(B, 'select other_id, activity_id, band, ix, iy from activity_crossings')).rows;
const cCross = (await as(C, 'select person_id, other_id, activity_id from activity_crossings')).rows;
ok('both are told, each on their own activity', bCross.length === 1 && bCross[0].other_id === C && bCross[0].activity_id === 'workout-b1' && cCross.length === 1 && cCross[0].other_id === B && cCross[0].activity_id === 'workout-c1');
ok('where they met is a square both were in', bCross[0].band === 55 && Math.abs(bCross[0].ix - 101) <= 1);
ok('publishing again adds no second crossing', (await publish(C, 'workout-c1', [[minute + 2, 55, 102, 201]])).rows[0].n === 0 && (await as(B, 'select count(*)::int as n from activity_crossings')).rows[0].n === 1);
ok('far apart is no crossing', (await publish(C, 'workout-c2', [[minute + 2, 55, 140, 201]])).rows[0].n === 0);
ok('someone who doesn’t share crosses no one', /switched off/.test((await fails(() => publish(D, 'workout-d1', [[minute + 1, 55, 101, 200]]))) ?? ''));
ok('nobody writes a crossing themselves', /permission denied|row-level security/.test((await fails(() => as(B, "insert into activity_crossings (person_id, other_id, activity_id, at, band, ix, iy) values ($1, $2, 'x', now(), 55, 1, 1)", [B, C]))) ?? ''));
await as(C, 'update activity_sharing set crossed = false');
ok('once someone stops sharing, nobody crosses paths with them', (await publish(B, 'workout-b2', [[minute + 2, 55, 102, 201]])).rows[0].n === 0);
await as(B, "insert into activity_heat (activity_id, sport, day, lines) values ('workout-b1', 'run', '2026-12-06', '[\"_p~iF~ps|U_ulLnnqC\"]')");
ok('your shared lines are yours to read', (await as(B, 'select * from activity_heat')).rows.length === 1);
ok('someone who doesn’t share the heatmap can’t read others’ lines', (await as(C, 'select * from activity_heat')).rows.length === 0 && (await as(D, 'select * from activity_heat')).rows.length === 0);
ok('nor add their own', /row-level security/.test((await fails(() => as(C, "insert into activity_heat (activity_id, sport, day, lines) values ('workout-c1', 'run', '2026-12-06', '[]')"))) ?? ''));
await as(C, 'update activity_sharing set heatmap = true');
ok('once both share it, they see each other’s lines', (await as(C, 'select person_id from activity_heat')).rows.length === 1);
ok('but never change them', (await as(C, "update activity_heat set lines = '[]' returning 1")).rows.length === 0 && (await as(C, 'delete from activity_heat returning 1')).rows.length === 0);
await as(B, 'update activity_sharing set heatmap = false');
ok('and once the owner stops sharing, theirs are gone from the others’', (await as(C, 'select * from activity_heat')).rows.length === 0);
ok('the routes themselves stay private all along', (await as(C, 'select * from temple_tracks')).rows.length === 0);

// ---- Mail's settings and the calendar: yours alone, and busy times only ----
await as(B, "insert into liferos_prefs (kind, data) values ('mail', '{\"rules\":[]}') on conflict (person_id, kind) do update set data = excluded.data");
await as(B, "insert into liferos_prefs (kind, data) values ('mail', '{\"rules\":[{\"id\":\"r1\"}]}') on conflict (person_id, kind) do update set data = excluded.data");
ok('your Mail settings save, and save again', (await as(B, "select jsonb_array_length(data->'rules') as n from liferos_prefs where kind = 'mail'")).rows[0]?.n === 1);
ok('nobody else reads your Mail settings', (await as(A, 'select * from liferos_prefs')).rows.length === 0);
ok('nobody writes settings in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into liferos_prefs (person_id, kind, data) values ($1, 'calendar', '{}')", [B]))) ?? ''));
await as(B, "insert into cal_calendars (id, data) values ('cal-b', '{\"name\":\"Calendar\"}')");
await as(B, "insert into cal_events (id, calendar_id, starts_at, ends_at, show_as, data) values ('ev-1', 'cal-b', '2026-11-05T09:00:00Z', '2026-11-05T10:00:00Z', 'busy', '{\"title\":\"Dentist\",\"location\":\"Main St\",\"start\":\"2026-11-05T09:00:00Z\",\"end\":\"2026-11-05T10:00:00Z\"}')");
await as(B, "insert into cal_events (id, calendar_id, starts_at, ends_at, show_as, data) values ('ev-2', 'cal-b', '2026-11-05T12:00:00Z', '2026-11-05T13:00:00Z', 'free', '{\"title\":\"Lunch\"}')");
ok('your calendar and events are yours alone', (await as(B, 'select * from cal_events')).rows.length === 2 && (await as(A, 'select * from cal_events')).rows.length === 0 && (await as(A, 'select * from cal_calendars')).rows.length === 0);
ok('nobody adds events in someone else’s name', /row-level security/.test((await fails(() => as(A, "insert into cal_events (id, person_id, calendar_id, starts_at, ends_at) values ('ev-x', $1, 'cal-b', now(), now())", [B]))) ?? ''));
ok('nobody changes someone else’s event', (await as(A, "update cal_events set data = '{}' where id = 'ev-1' returning id")).rows.length === 0);
const busy = (await as(A, "select * from cal_busy(array[$1]::uuid[], '2026-11-05T00:00:00Z', '2026-11-06T00:00:00Z')", [B])).rows;
ok('others see when you’re busy, and nothing else', busy.length === 1 && !JSON.stringify(busy).includes('Dentist') && !JSON.stringify(busy).includes('Main St'), JSON.stringify(busy));
ok('free time isn’t busy', !busy.some((r) => r.show_as === 'free'));
await as(B, "insert into liferos_prefs (kind, data) values ('calendar', '{\"shareBusy\":false}') on conflict (person_id, kind) do update set data = excluded.data");
ok('switched off, nobody sees even when you’re busy', (await as(A, "select * from cal_busy(array[$1]::uuid[], '2026-11-05T00:00:00Z', '2026-11-06T00:00:00Z')", [B])).rows.length === 0);
ok('a calendar event stays a sensible size', /cal_events_size/.test((await fails(() => as(B, "insert into cal_events (id, calendar_id, starts_at, ends_at, data) values ('ev-big', 'cal-b', now(), now(), $1)", [{ notes: 'x'.repeat(40_000) + Math.random() }]))) ?? ''));

// ---- Worlds: private until shared, viewers read, editors change, the owner and admins share, only the owner deletes ----
{
  const world = (members = []) => JSON.stringify({ id: 'w-1', name: 'Coast', ownerId: B, members, types: [] });
  await as(B, 'insert into world_spaces (id, data) values ($1, $2)', ['w-1', world()]);
  await as(B, "insert into world_items (id, world_id, data) values ('c-1', 'w-1', '{\"kind\":\"card\",\"name\":\"Mira\"}')");
  ok('a world is private to its owner', (await as(A, 'select * from world_spaces')).rows.length === 0 && (await as(A, 'select * from world_items')).rows.length === 0);
  ok('nobody makes a world in someone else’s name', /row-level security/.test((await fails(() => as(A, 'insert into world_spaces (id, data) values ($1, $2)', ['w-x', JSON.stringify({ id: 'w-x', name: 'X', ownerId: B, members: [] })]))) ?? ''));
  await as(B, 'update world_spaces set data = $1 where id = $2', [world([{ personId: A, role: 'viewer' }, { personId: C, role: 'editor' }]), 'w-1']);
  ok('shared, members see the world and its cards', (await as(A, 'select * from world_items')).rows.length === 1 && (await as(C, 'select * from world_spaces')).rows.length === 1);
  ok('a viewer can’t change a card', (await as(A, "update world_items set data = '{\"kind\":\"card\",\"name\":\"X\"}' where id = 'c-1' returning id")).rows.length === 0);
  ok('a viewer can’t add a card', /row-level security/.test((await fails(() => as(A, "insert into world_items (id, world_id, data) values ('c-a', 'w-1', '{}')"))) ?? ''));
  await as(C, "insert into world_items (id, world_id, data) values ('c-2', 'w-1', '{\"kind\":\"card\",\"name\":\"Harrow\"}')");
  ok('an editor adds and changes cards', (await as(C, "update world_items set data = '{\"kind\":\"card\",\"name\":\"Old Harrow\"}' where id = 'c-2' returning id")).rows.length === 1);
  ok('an item says who changed it last', (await db.query("select updated_by from world_items where id = 'c-2'")).rows[0]?.updated_by === C);
  ok('an editor can’t share the world', /Only the owner/.test((await fails(() => as(C, 'update world_spaces set data = $1 where id = $2', [world([{ personId: A, role: 'admin' }, { personId: C, role: 'editor' }]), 'w-1']))) ?? ''));
  ok('an editor changes the world’s types', (await as(C, 'update world_spaces set data = $1 where id = $2 returning id', [JSON.stringify({ ...JSON.parse(world([{ personId: A, role: 'viewer' }, { personId: C, role: 'editor' }])), types: [{ id: 't-1', name: 'Place' }] }), 'w-1'])).rows.length === 1);
  ok('only the owner deletes a world', (await as(C, "delete from world_spaces where id = 'w-1' returning id")).rows.length === 0);
  // Writing together: a world's rooms are for its owner and editors (viewers follow the saved text).
  {
    await db.exec("insert into realtime.messages (topic) values ('world:w-1:c-1:text'), ('world:w-x:c-1:text')");
    const inRoom = async (uid, topic) => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false)`);
      return (await as(uid, 'select count(*)::int as n from realtime.messages')).rows[0].n > 0;
    };
    const speaks = async (uid, topic) => {
      await db.exec(`select set_config('realtime.topic', '${topic}', false)`);
      return (await fails(() => as(uid, "insert into realtime.messages (topic) values ('x')"))) === null;
    };
    ok('the owner and an editor join a chapter’s room', (await inRoom(B, 'world:w-1:c-1:text')) && (await inRoom(C, 'world:w-1:c-1:text')));
    ok('a viewer and an outsider don’t', !(await inRoom(A, 'world:w-1:c-1:text')) && !(await inRoom(D, 'world:w-1:c-1:text')));
    ok('a room of a world that isn’t there is refused', !(await inRoom(B, 'world:w-x:c-1:text')));
    ok('an editor speaks in it, a viewer doesn’t', (await speaks(C, 'world:w-1:c-1:text')) && !(await speaks(A, 'world:w-1:c-1:text')));
    ok('the page rooms still work under the merged rule', (await db.query("select count(*)::int as n from pg_policies where schemaname = 'realtime' and tablename = 'messages'")).rows[0].n === 2);
    await db.exec("select set_config('realtime.topic', '', false); delete from realtime.messages");
  }
  ok('an item can’t move to another world', /another world/.test((await fails(() => as(B, "update world_items set world_id = 'w-2' where id = 'c-1'"))) ?? ''));
  ok('an item stays a sensible size', /world_items_size/.test((await fails(() => as(B, "insert into world_items (id, world_id, data) values ('c-big', 'w-1', $1)", [{ html: 'x'.repeat(600_000) + Math.random() }]))) ?? ''));
  await as(A, "select world_leave('w-1')");
  ok('a member leaves, taking only themselves off', (await as(A, 'select * from world_spaces')).rows.length === 0 && (await as(C, 'select * from world_spaces')).rows.length === 1);
  // Maps' pictures: the world's members see them, its editors add, replace and delete them.
  ok('the world files bucket is private with a size limit', (await db.query("select public, file_size_limit from storage.buckets where id = 'world-files'")).rows[0]?.public === false && Number((await db.query("select file_size_limit from storage.buckets where id = 'world-files'")).rows[0]?.file_size_limit) === 15728640);
  await as(C, "insert into storage.objects (bucket_id, name) values ('world-files', 'w-1/map1')");
  ok('an editor adds a map’s picture, the owner sees it', (await as(B, "select * from storage.objects where name = 'w-1/map1'")).rows.length === 1);
  ok('someone who left can’t see it', (await as(A, "select * from storage.objects where name = 'w-1/map1'")).rows.length === 0);
  ok('outsiders can’t see it or add to the world', (await as(D, "select * from storage.objects where name = 'w-1/map1'")).rows.length === 0 && /row-level security/.test((await fails(() => as(D, "insert into storage.objects (bucket_id, name) values ('world-files', 'w-1/x')"))) ?? ''));
  ok('nothing goes outside a world’s folder', /row-level security/.test((await fails(() => as(C, "insert into storage.objects (bucket_id, name) values ('world-files', 'loose')"))) ?? ''));
  ok('outsiders can’t delete it', (await as(D, "delete from storage.objects where name = 'w-1/map1' returning id")).rows.length === 0);
  ok('an editor deletes it', (await as(C, "delete from storage.objects where name = 'w-1/map1' returning id")).rows.length === 1);
  await as(C, "insert into storage.objects (bucket_id, name) values ('world-files', 'w-1/map2')");
  await db.exec('set role anon');
  ok('signed-out visitors can’t leave or look', /permission denied/.test((await fails(() => db.query("select world_leave('w-1')"))) ?? ''));
  await db.exec('reset role');
  await as(B, "delete from world_spaces where id = 'w-1'");
  ok('deleting a world takes its cards with it', (await db.query("select count(*)::int as n from world_items where world_id = 'w-1'")).rows[0].n === 0);
  await as(B, 'insert into world_spaces (id, data) values ($1, $2)', ['w-1', world()]);
}

// ---- Published sites: the world's sharers publish; readers get only the snapshot, through world_site_open ----
{
  const world = (members = []) => JSON.stringify({ id: 'w-s', name: 'Coast', ownerId: B, members, types: [] });
  await as(B, 'insert into world_spaces (id, data) values ($1, $2)', ['w-s', world([{ personId: A, role: 'viewer' }, { personId: C, role: 'editor' }, { personId: D, role: 'admin' }])]);
  await as(C, "insert into world_items (id, world_id, data) values ('site-1', 'w-s', '{\"kind\":\"site\",\"name\":\"The Coast\"}')");
  ok('a site’s settings are an item of its world', (await db.query("select kind from world_items where id = 'site-1'")).rows[0]?.kind === 'site');
  // Stage 8: a world's languages are its items too.
  await as(C, "insert into world_items (id, world_id, data) values ('lang-1', 'w-s', '{\"kind\":\"language\",\"name\":\"Old Tongue\",\"words\":[]}')");
  ok('a language is an item of its world', (await db.query("select kind from world_items where id = 'lang-1'")).rows[0]?.kind === 'language');
  // Stage 11: a character's journeys are its world's items too.
  await as(C, "insert into world_items (id, world_id, data) values ('journey-1', 'w-s', '{\"kind\":\"journey\",\"name\":\"The road east\",\"stops\":[],\"legs\":[]}')");
  ok('a journey is an item of its world', (await db.query("select kind from world_items where id = 'journey-1'")).rows[0]?.kind === 'journey');
  ok('a viewer can’t change a journey', (await as(A, "update world_items set data = '{\"kind\":\"journey\",\"name\":\"X\"}' where id = 'journey-1' returning id")).rows.length === 0);
  ok('a viewer can’t change a language', (await as(A, "update world_items set data = '{\"kind\":\"language\",\"name\":\"X\"}' where id = 'lang-1' returning id")).rows.length === 0);
  ok('an unknown kind is still refused', /world_items_kind_check/.test((await fails(() => as(C, "insert into world_items (id, world_id, data) values ('odd-1', 'w-s', '{\"kind\":\"spaceship\"}')"))) ?? ''));
  ok('an editor can’t publish', /Only the world/.test((await fails(() => as(C, "select world_site_claim('site-1', 'w-s', 'the-coast')"))) ?? ''));
  ok('someone outside the world can’t either', /Only the world/.test((await fails(() => as(E, "select world_site_claim('site-1', 'w-s', 'the-coast')"))) ?? ''));
  const claimed = (await as(B, "select world_site_claim('site-1', 'w-s', 'the-coast') as r")).rows[0].r;
  ok('the owner claims an address, and gets the site’s file key', /^[0-9a-f]{32}$/.test(claimed.fileKey ?? ''), JSON.stringify(claimed));
  ok('an admin may publish too', (await as(D, "select world_site_claim('site-1', 'w-s', 'the-coast') as r")).rows[0].r.fileKey === claimed.fileKey);
  ok('an address is the site’s own', /taken/.test((await fails(() => as(B, "select world_site_claim('site-2', 'w-s', 'the-coast')"))) ?? ''));
  ok('an address is letters, digits and dashes', /can.t be used/.test((await fails(() => as(B, "select world_site_claim('site-2', 'w-s', 'The Coast!')"))) ?? '') && /can.t be used/.test((await fails(() => as(B, "select world_site_claim('site-2', 'w-s', 'admin')"))) ?? ''));
  ok('nobody writes the table directly', /permission denied/.test((await fails(() => as(B, "update world_sites set address = 'x-y-z' where id = 'site-1'"))) ?? ''));
  const open = async (addr, pass = null, uid = null) => {
    if (uid) return (await as(uid, 'select world_site_open($1, $2) as r', [addr, pass])).rows[0].r;
    await db.exec('set role anon');
    try {
      return (await db.query('select world_site_open($1, $2) as r', [addr, pass])).rows[0].r;
    } finally {
      await db.exec('reset role');
    }
  };
  ok('a claimed site isn’t there for readers until it’s published', (await open('the-coast')).status === 'missing');
  const snap = { v: 1, site: { name: 'The Coast' }, cards: [{ id: 'c-1', name: 'Mira' }] };
  ok('an editor can’t put a snapshot up', /Only the world/.test((await fails(() => as(C, 'select world_site_publish($1, $2)', ['site-1', snap]))) ?? ''));
  await as(B, 'select world_site_publish($1, $2)', ['site-1', snap]);
  const read = await open('the-coast');
  ok('anyone with the address reads the snapshot', read.status === 'ok' && read.snapshot.cards[0].name === 'Mira', JSON.stringify(read).slice(0, 200));
  ok('a wrong address reads nothing', (await open('the-coat')).status === 'missing');
  ok('something that isn’t a snapshot isn’t published', /isn.t a site/.test((await fails(() => as(B, 'select world_site_publish($1, $2)', ['site-1', { cards: [] }]))) ?? ''));
  await db.exec('set role anon');
  ok('signed-out readers can’t read the table itself', /permission denied/.test((await fails(() => db.query('select * from world_sites'))) ?? ''));
  ok('or the passwords', /permission denied/.test((await fails(() => db.query('select * from world_site_secrets'))) ?? ''));
  ok('or publish', /permission denied/.test((await fails(() => db.query("select world_site_publish('site-1', '{\"v\":1}')"))) ?? ''));
  await db.exec('reset role');
  ok('members of the world don’t see the table unless they publish', (await as(A, 'select * from world_sites')).rows.length === 0 && (await as(B, 'select * from world_sites')).rows.length === 1);
  ok('nobody signed in reads the passwords', /permission denied/.test((await fails(() => as(B, 'select * from world_site_secrets'))) ?? ''));

  // A password.
  ok('a password is at least 4 characters', /4 to 200/.test((await fails(() => as(B, "select world_site_set_password('site-1', 'abc')"))) ?? ''));
  const newKey = (await as(B, "select world_site_set_password('site-1', 'harbour lights') as k")).rows[0].k;
  ok('a new password gives the site a new file key', /^[0-9a-f]{32}$/.test(newKey) && newKey !== claimed.fileKey);
  ok('the password is kept hashed', !(await db.query('select hash from world_site_secrets')).rows[0].hash.includes('harbour'));
  ok('with a password, readers are asked for it', (await open('the-coast')).status === 'password' && !(await open('the-coast')).snapshot);
  ok('a wrong password reads nothing', (await open('the-coast', 'harbour light')).status === 'wrong' && !(await open('the-coast', 'harbour light')).snapshot);
  ok('the right one reads the snapshot', (await open('the-coast', 'harbour lights')).status === 'ok');
  ok('the world’s own members skip it', (await open('the-coast', null, A)).status === 'ok' && (await open('the-coast', null, D)).status === 'ok');
  await as(B, "select world_site_set_password('site-1', 'storm')");
  ok('a changed password locks the old one out', (await open('the-coast', 'harbour lights')).status === 'wrong' && (await open('the-coast', 'storm')).status === 'ok');
  ok('an editor can’t change the password', /Only the world/.test((await fails(() => as(C, "select world_site_set_password('site-1', '')"))) ?? ''));
  await as(B, "select world_site_set_password('site-1', '')");
  ok('taking the password off opens it again', (await open('the-coast')).status === 'ok' && (await db.query('select count(*)::int as n from world_site_secrets')).rows[0].n === 0);

  // Republishing, going back, taking down.
  await as(B, 'select world_site_publish($1, $2)', ['site-1', { ...snap, cards: [{ id: 'c-1', name: 'Mira Vell' }] }]);
  ok('republishing replaces what readers get', (await open('the-coast')).snapshot.cards[0].name === 'Mira Vell');
  await as(B, "select world_site_rollback('site-1')");
  ok('going back puts the version before up', (await open('the-coast')).snapshot.cards[0].name === 'Mira');
  await as(B, "select world_site_rollback('site-1')");
  ok('and going back again comes forward', (await open('the-coast')).snapshot.cards[0].name === 'Mira Vell');
  await as(B, "select world_site_unpublish('site-1')");
  ok('taking it down leaves readers nothing', (await open('the-coast')).status === 'missing');
  ok('…but keeps its address', /taken/.test((await fails(() => as(B, "select world_site_claim('site-2', 'w-s', 'the-coast')"))) ?? ''));
  await as(B, "select world_site_rollback('site-1')");
  ok('and it can go back up', (await open('the-coast')).status === 'ok');

  // Its files: public to read by address, written only by who publishes, only in the site's own folder.
  ok('the site files bucket is public, with a size limit', (await db.query("select public from storage.buckets where id = 'world-sites'")).rows[0]?.public === true);
  await as(D, "insert into storage.objects (bucket_id, name) values ('world-sites', 'site-1/abc.webp')");
  ok('an admin adds a site’s file', (await as(B, "select * from storage.objects where name = 'site-1/abc.webp'")).rows.length === 1);
  ok('an editor can’t', /row-level security/.test((await fails(() => as(C, "insert into storage.objects (bucket_id, name) values ('world-sites', 'site-1/x.webp')"))) ?? ''));
  ok('nothing goes in a folder that isn’t a site', /row-level security/.test((await fails(() => as(B, "insert into storage.objects (bucket_id, name) values ('world-sites', 'w-s/x.webp')"))) ?? ''));
  ok('an editor can’t delete one', (await as(C, "delete from storage.objects where name = 'site-1/abc.webp' returning id")).rows.length === 0);
  await as(B, "delete from storage.objects where name = 'site-1/abc.webp'");

  // Removing a site, and a world taking its sites with it.
  ok('an editor can’t remove a site', /Only the world/.test((await fails(() => as(C, "select world_site_remove('site-1')"))) ?? ''));
  await as(B, "select world_site_remove('site-1')");
  ok('removing a site frees its address', (await as(B, "select world_site_claim('site-2', 'w-s', 'the-coast') as r")).rows[0].r.fileKey.length === 32);
  await as(B, "select world_site_set_password('site-2', 'secret!')");
  await as(B, "delete from world_spaces where id = 'w-s'");
  ok('deleting a world takes its sites and their passwords with it', (await db.query('select (select count(*) from world_sites) + (select count(*) from world_site_secrets) as n')).rows[0].n == 0);
}

// ---- Games together: a room's people see it, each writes only their own numbers ----
{
  await as(A, "insert into game_rooms (id, kind, created_by, member_ids, invited_ids, data) values ('g1', 'raid', $1, $2, $3, '{\"boss\":\"king-slime\"}')", [A, [A], [B, C]]);
  ok('you set up a game and invite people here', (await as(A, "select * from game_rooms where id = 'g1'")).rows.length === 1);
  ok('the people invited see it', (await as(B, "select * from game_rooms where id = 'g1'")).rows.length === 1);
  ok('nobody else does', (await as(D, "select * from game_rooms where id = 'g1'")).rows.length === 0);
  ok('you can’t set one up in someone else’s name', /row-level security/.test((await fails(() => as(B, "insert into game_rooms (id, kind, created_by, member_ids) values ('g2', 'race', $1, $2)", [A, [A]]))) ?? ''));
  ok('nor put people in it without asking them', /row-level security/.test((await fails(() => as(A, "insert into game_rooms (id, kind, created_by, member_ids) values ('g3', 'race', $1, $2)", [A, [A, B]]))) ?? ''));
  ok('nor invite someone who isn’t in this LiferOS', /row-level security/.test((await fails(() => as(A, "insert into game_rooms (id, kind, created_by, member_ids, invited_ids) values ('g4', 'race', $1, $2, $3)", [A, [A], [E]]))) ?? ''));
  ok('nor one that has already started', /row-level security/.test((await fails(() => as(A, "insert into game_rooms (id, kind, created_by, member_ids, data) values ('g5', 'race', $1, $2, '{\"startedAt\":1}')", [A, [A]]))) ?? ''));
  ok('a game is four people at most', /game_rooms_people/.test((await fails(() => as(A, "insert into game_rooms (id, kind, created_by, member_ids, invited_ids) values ('g6', 'race', $1, $2, $3)", [A, [A], [B, C, D, B]]))) ?? ''));
  ok('nobody changes a room by hand', /permission denied/.test((await fails(() => as(A, "update game_rooms set data = '{}' where id = 'g1'"))) ?? ''));

  await as(A, "insert into game_players (room_id, person_id, data) values ('g1', $1, '{\"share\":400}')", [A]);
  ok('an invitation isn’t a seat: you can’t write numbers before you join', /row-level security/.test((await fails(() => as(B, "insert into game_players (room_id, person_id, data) values ('g1', $1, '{}')", [B]))) ?? ''));
  ok('…nor see the players’ numbers', (await as(B, "select * from game_players where room_id = 'g1'")).rows.length === 0);
  ok('the game can’t start with one player', /someone else/.test((await fails(() => as(A, "select game_room_start('g1', 7)"))) ?? ''));
  await as(B, "select game_room_join('g1')");
  ok('the invited join it', (await as(A, "select member_ids, invited_ids from game_rooms where id = 'g1'")).rows[0]?.member_ids.length === 2);
  ok('someone not invited can’t', /invited/.test((await fails(() => as(D, "select game_room_join('g1')"))) ?? ''));
  await as(B, "insert into game_players (room_id, person_id, data) values ('g1', $1, '{\"share\":300}')", [B]);
  ok('players see each other’s numbers', (await as(B, "select * from game_players where room_id = 'g1'")).rows.length === 2);
  ok('nobody writes someone else’s numbers', /row-level security/.test((await fails(() => as(B, "insert into game_players (room_id, person_id, data) values ('g1', $1, '{}') on conflict (room_id, person_id) do update set data = excluded.data", [A]))) ?? '') && (await as(B, "update game_players set data = '{}' where person_id = $1 returning person_id", [A])).rows.length === 0);
  ok('the numbers stay small', /game_players_size/.test((await fails(() => as(B, "update game_players set data = jsonb_build_object('x', repeat('x', 30000)) where person_id = $1", [B]))) ?? ''));
  await as(B, "select game_room_invite('g1', $1)", [[D]]);
  ok('a player invites someone else before it starts', (await as(D, "select * from game_rooms where id = 'g1'")).rows.length === 1);
  ok('only who set it up starts it', /Only the person/.test((await fails(() => as(B, "select game_room_start('g1', 7)"))) ?? ''));
  const started = (await as(A, "select game_room_start('g1', 7) as d")).rows[0].d;
  ok('it starts on the database’s clock, for a week', started.endsAt - started.startedAt === 7 * 86400000 && started.boss === 'king-slime');
  ok('invitations nobody took go when it starts', (await as(A, "select invited_ids from game_rooms where id = 'g1'")).rows[0]?.invited_ids.length === 0 && (await as(D, "select * from game_rooms where id = 'g1'")).rows.length === 0);
  ok('nobody joins once it’s on', /invited|started/.test((await fails(() => as(D, "select game_room_join('g1')"))) ?? ''));
  ok('someone outside can’t settle it', /aren’t in/.test((await fails(() => as(D, "select game_room_settle('g1', '{\"outcome\":\"won\"}')"))) ?? ''));
  await as(B, "select game_room_settle('g1', '{\"outcome\":\"won\",\"at\":5}')");
  await as(A, "select game_room_settle('g1', '{\"outcome\":\"escaped\",\"at\":9}')");
  ok('how it ended is written once, by whoever saw it first', (await as(A, "select data from game_rooms where id = 'g1'")).rows[0]?.data.ended.outcome === 'won');
  await as(B, "select game_room_leave('g1')");
  ok('leaving a game that’s on keeps what you did in it', (await as(A, "select * from game_players where room_id = 'g1'")).rows.length === 2 && (await as(B, "select * from game_rooms where id = 'g1'")).rows.length === 0);
  await as(A, "select game_room_leave('g1')");
  ok('the last one out takes the room and its numbers away', (await db.query("select (select count(*) from game_rooms where id = 'g1') + (select count(*) from game_players where room_id = 'g1') as n")).rows[0].n == 0);

  // Before it starts: no thanks, and calling it off.
  await as(A, "insert into game_rooms (id, kind, created_by, member_ids, invited_ids) values ('g7', 'race', $1, $2, $3)", [A, [A], [B, C]]);
  await as(C, "select game_room_leave('g7')");
  ok('saying no to an invitation takes you off it', (await as(A, "select invited_ids from game_rooms where id = 'g7'")).rows[0]?.invited_ids.length === 1);
  await as(B, "select game_room_join('g7')");
  await as(B, "insert into game_players (room_id, person_id) values ('g7', $1)", [B]);
  await as(B, "select game_room_leave('g7')");
  ok('leaving before it starts takes your row with you', (await as(A, "select * from game_players where room_id = 'g7'")).rows.length === 0);
  await as(A, "select game_room_leave('g7')");
  ok('the person who set it up calls it off', (await db.query("select count(*)::int as n from game_rooms where id = 'g7'")).rows[0].n === 0);
}

// ---- What Supabase's advisors check stays fixed ----
const names = async (sql, params = []) => (await db.query(sql, params)).rows.map((r) => r.name);
// world_site_open is the one door published worlds have, on purpose (20261126000000_liferos_world_sites.sql): it
// checks a password against a table nobody may read, and answers with the published copy only.
const VISITOR_DOORS = ['world_site_open'];
const openDefiners = await names("select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and has_function_privilege('anon', p.oid, 'execute') and p.proname <> all($1)", [VISITOR_DOORS]);
ok('signed-out visitors can’t run any SECURITY DEFINER function (but published worlds’ door)', openDefiners.length === 0, openDefiners.join(', '));
const unpinned = await names("select p.proname as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')");
ok('every function has a fixed search_path', unpinned.length === 0, unpinned.join(', '));
const policies = (await db.query("select tablename || ': ' || policyname as name, coalesce(qual, '') || ' ' || coalesce(with_check, '') as rule from pg_policies where schemaname = 'public'")).rows;
const perRow = policies.filter((p) => /auth\.uid\(\)(?! AS uid\))/.test(p.rule)).map((p) => p.name);
ok('every rule looks up who’s signed in once per query', perRow.length === 0, perRow.join(', '));
const overlapping = await names("select tablename || ' ' || cmd as name from (select tablename, unnest(case when cmd = 'ALL' then array['SELECT', 'INSERT', 'UPDATE', 'DELETE'] else array[cmd] end) as cmd from pg_policies where schemaname = 'public' and permissive = 'PERMISSIVE') p group by tablename, cmd having count(*) > 1");
ok('no table has two overlapping rules for the same action', overlapping.length === 0, overlapping.join(', '));

// ---- Running the whole setup again over data that is already there ----
// This is what pasting "Copy the setup" into the SQL editor does after an update: every migration again, in order, with
// the person's pages, Temple items (including a body, the kind a later migration added) and files in place. A step that
// narrows a rule the data already breaks stops the whole paste (it did, once: temple_items' kinds).
await db.exec(`insert into public.temple_items (id, person_id, kind, data) values ('rerun-body', '${A}', 'body', '{}'::jsonb) on conflict (id) do nothing`);
{
  let problem = null;
  for (const file of migrations) {
    try {
      await db.exec(fs.readFileSync(path.join(here, '..', 'migrations', file), 'utf8'));
    } catch (error) {
      problem = `${file}: ${error.message}`;
      break;
    }
  }
  ok('the whole setup can be run again over existing data', problem === null, problem ?? '');
  ok('…and the data is still there', (await db.query("select kind from public.temple_items where id = 'rerun-body'")).rows[0]?.kind === 'body');
}

// ---- The dev reset (supabase/reset-dev-data.sql), last: it empties everything ----
const reset = fs.readFileSync(path.join(here, '..', 'reset-dev-data.sql'), 'utf8');
const stopped = await fails(() => db.exec(reset));
await db.exec('rollback').catch(() => {});
ok('the reset stops, changing nothing, while CRM files remain', /Empty the CRM/.test(stopped ?? '') && (await db.query('select count(*)::int as n from auth.users')).rows[0].n > 0);
await db.exec("delete from storage.objects where bucket_id = 'crm-files'"); // online, Storage's Empty bucket does this
const stoppedAgain = await fails(() => db.exec(reset));
await db.exec('rollback').catch(() => {});
ok('…and while maps’ pictures remain', /Empty the worlds/.test(stoppedAgain ?? ''));
await db.exec("delete from storage.objects where bucket_id = 'world-files'");
await db.exec(reset);
const left = (await db.query(`select (select count(*) from auth.users) + (select count(*) from liferos_people) + (select count(*) from liferos_allowed_emails)
  + (select count(*) from crm_spaces) + (select count(*) from crm_records) + (select count(*) from crm_activities) + (select count(*) from crm_views)
  + (select count(*) from ws_documents) + (select count(*) from ws_notebooks) + (select count(*) from ws_boards) + (select count(*) from ws_progress)
  + (select count(*) from temple_days) + (select count(*) from temple_items) + (select count(*) from temple_totals)
  + (select count(*) from temple_journal) + (select count(*) from temple_cards) + (select count(*) from temple_workouts) + (select count(*) from temple_tracks)
  + (select count(*) from activity_sharing) + (select count(*) from activity_marks) + (select count(*) from activity_crossings) + (select count(*) from activity_heat)
  + (select count(*) from world_spaces) + (select count(*) from world_items) + (select count(*) from world_sites)
  + (select count(*) from game_rooms) + (select count(*) from game_players)
  + (select count(*) from phone_texts) + (select count(*) from phone_devices) + (select count(*) from liferos_vaults) as n`)).rows[0].n;
ok('then it leaves no accounts or data behind', Number(left) === 0, `${left} rows left`);

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
