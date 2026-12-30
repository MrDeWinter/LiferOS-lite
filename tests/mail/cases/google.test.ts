// The Google relay against a stand-in Google on this computer: the sign-in's address (PKCE, offline access, the scopes
// LiferOS asks for, a state the social door takes back), the code turned into a lasting sign-in, an expiring sign-in
// renewed and handed back, Meet links, the calendar list, events with Google's sync tokens (and starting over when
// Google says the token is too old), invitations never sent by Google, and refusals in words.
import assert from 'node:assert/strict';
import http from 'node:http';

const seen: { path: string; method: string; body: string; auth?: string }[] = [];
const uploads: { method: string; path: string; metadata: { name?: string; mimeType?: string }; mediaType?: string; media: string }[] = [];
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
let driveMode: 'ok' | 'no-scope' | 'api-off' = 'ok';
let token = 'access-1';
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    seen.push({ path: req.url ?? '', method: req.method ?? '', body, auth: req.headers.authorization });
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname === '/token') {
      const form = new URLSearchParams(body);
      if (form.get('grant_type') === 'authorization_code') {
        if (form.get('code') !== 'good-code' || !form.get('code_verifier')) return json(400, { error: 'invalid_grant', error_description: 'Bad code' });
        return json(200, { access_token: token, refresh_token: 'refresh-1', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/meetings.space.created' });
      }
      if (form.get('refresh_token') === 'refresh-1') {
        token = 'access-2';
        return json(200, { access_token: token, expires_in: 3600 });
      }
      return json(400, { error: 'invalid_grant' });
    }
    if (req.headers.authorization !== `Bearer ${token}`) return json(401, { error: { message: 'Invalid Credentials' } });
    if (url.pathname === '/userinfo') return json(200, { email: 'me@gmail.com', name: 'Me' });
    if (url.pathname === '/meet/spaces') return json(200, { name: 'spaces/abc', meetingUri: 'https://meet.google.com/abc-defg-hij', meetingCode: 'abc-defg-hij' });
    if (url.pathname === '/cal/users/me/calendarList') return json(200, { items: [{ id: 'primary@gmail.com', summary: 'Me', primary: true, backgroundColor: '#4285f4', accessRole: 'owner' }] });
    if (url.pathname === '/cal/calendars/primary%40gmail.com/events' && req.method === 'GET') {
      if (url.searchParams.get('syncToken') === 'old') return json(410, { error: { message: 'Sync token is no longer valid' } });
      return json(200, { items: [{ id: 'g1', status: 'confirmed', summary: 'Dentist', start: { dateTime: '2026-11-05T09:00:00+01:00' }, end: { dateTime: '2026-11-05T10:00:00+01:00' } }], nextSyncToken: 'sync-2' });
    }
    if (url.pathname === '/cal/calendars/primary%40gmail.com/events' && req.method === 'POST') return json(200, { id: 'g2', etag: '"1"', ...JSON.parse(body) });
    // Google Drive, as its API v3 documents it.
    if (url.pathname.startsWith('/drive/') || url.pathname.startsWith('/upload/')) {
      if (driveMode === 'no-scope') return json(403, { error: { code: 403, message: 'Request had insufficient authentication scopes.', status: 'PERMISSION_DENIED', details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } });
      if (driveMode === 'api-off') return json(403, { error: { code: 403, message: 'Google Drive API has not been used in project 123 before or it is disabled.', status: 'PERMISSION_DENIED', details: [{ reason: 'SERVICE_DISABLED' }] } });
    }
    if (url.pathname === '/drive/files' && req.method === 'GET') {
      const q = url.searchParams.get('q') ?? '';
      if (!q.includes("mimeType='application/vnd.google-apps.document'") || !q.includes('trashed=false')) return json(400, { error: { message: 'Invalid Value' } });
      if (!url.searchParams.get('fields')?.includes('files(')) return json(400, { error: { message: 'Invalid field selection' } });
      return json(200, { files: [{ id: 'doc-abcdefghij1', name: 'Plan', mimeType: 'application/vnd.google-apps.document', modifiedTime: '2026-11-19T10:00:00Z', webViewLink: 'https://docs.google.com/document/d/doc-abcdefghij1/edit', owners: [{ displayName: 'Me', me: true }] }] });
    }
    if (url.pathname === '/drive/files/doc-abcdefghij1' && req.method === 'GET') return json(200, { id: 'doc-abcdefghij1', name: 'Plan', mimeType: 'application/vnd.google-apps.document', webViewLink: 'https://docs.google.com/document/d/doc-abcdefghij1/edit' });
    if (url.pathname === '/drive/files/doc-abcdefghij1/export') {
      if (url.searchParams.get('mimeType') !== DOCX) return json(400, { error: { message: 'Export only supports Docs Editors files' } });
      res.writeHead(200, { 'content-type': DOCX });
      return res.end(Buffer.from('PK-a-word-file'));
    }
    if (url.pathname.startsWith('/upload/drive/files')) {
      if (url.searchParams.get('uploadType') !== 'multipart') return json(400, { error: { message: 'Bad upload type' } });
      const boundary = /multipart\/related; boundary=(.+)$/.exec(String(req.headers['content-type']))?.[1];
      if (!boundary) return json(400, { error: { message: 'Bad content type' } });
      const parts = body.split(`--${boundary}`).filter((p) => p.trim() && p.trim() !== '--');
      if (parts.length !== 2) return json(400, { error: { message: 'Expected metadata and media' } });
      const metadata = JSON.parse(parts[0].split('\r\n\r\n')[1]);
      const mediaType = /Content-Type: (.+)\r\n/.exec(parts[1])?.[1];
      uploads.push({ method: req.method ?? '', path: url.pathname, metadata, mediaType, media: parts[1].split('\r\n\r\n')[1].replace(/\r\n$/, '') });
      if (req.method === 'PATCH' && url.pathname === '/upload/drive/files/gone-abcdefghij') return json(404, { error: { message: 'File not found' } });
      const id = req.method === 'PATCH' ? url.pathname.split('/').pop() : 'new-abcdefghij1';
      return json(200, { id, name: metadata.name, webViewLink: `https://docs.google.com/document/d/${id}/edit` });
    }
    return json(404, { error: { message: 'Not found' } });
  });
});
await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = (server.address() as { port: number }).port;
const at = `http://127.0.0.1:${port}`;
process.env.LIFEROS_SOCIAL_ALLOW_PRIVATE = '1';
process.env.LIFEROS_SOCIAL_ENDPOINTS = JSON.stringify({ google: { auth: `${at}/auth`, token: `${at}/token`, userinfo: `${at}/userinfo`, calendar: `${at}/cal`, meet: `${at}/meet`, drive: `${at}/drive`, driveUpload: `${at}/upload/drive` } });

// @ts-expect-error plain JavaScript
const { handleGoogleAction, SCOPES, DRIVE_SCOPES } = await import('../../../vite-plugins/google/relay.mjs');

const start = await handleGoogleAction('oauth-start', { clientId: 'my-app', redirectUri: 'http://localhost:5175/' });
const url = new URL(start.url);
assert.equal(url.searchParams.get('access_type'), 'offline');
assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
assert.equal(url.searchParams.get('scope'), SCOPES.join(' '));
assert.ok(start.state.startsWith('liferos-social.google.'), 'the social door takes the answer back');
assert.ok(start.verifier.length > 40);

const refused = await handleGoogleAction('oauth-finish', { clientId: 'my-app', clientSecret: 's', redirectUri: 'http://localhost:5175/', code: 'bad', verifier: start.verifier }).catch((e: Error) => e);
assert.match(String((refused as Error).message), /didn’t sign you in: Bad code/);

const done = await handleGoogleAction('oauth-finish', { clientId: 'my-app', clientSecret: 's', redirectUri: 'http://localhost:5175/', code: 'good-code', verifier: start.verifier });
assert.equal(done.email, 'me@gmail.com');
assert.equal(done.calendar, true);
assert.equal(done.meet, true);
assert.equal(done.secret.refreshToken, 'refresh-1');

const meet = await handleGoogleAction('meet', { secret: done.secret });
assert.equal(meet.url, 'https://meet.google.com/abc-defg-hij');
assert.equal(meet.renewedSecret, undefined, 'a fresh sign-in isn’t renewed');

// About to run out: renewed first, and handed back with the answer.
const expiring = { ...done.secret, expiresAt: Date.now() + 30_000 };
const list = await handleGoogleAction('calendars', { secret: expiring });
assert.equal(list.calendars[0].primary, true);
assert.equal(list.renewedSecret.accessToken, 'access-2');

const events = await handleGoogleAction('events', { secret: list.renewedSecret, calendarId: 'primary@gmail.com', timeMin: '2026-05-01T00:00:00Z' });
assert.equal(events.items[0].summary, 'Dentist');
assert.equal(events.nextSyncToken, 'sync-2');
const stale = await handleGoogleAction('events', { secret: list.renewedSecret, calendarId: 'primary@gmail.com', syncToken: 'old' });
assert.equal(stale.fullResync, true);

const inserted = await handleGoogleAction('insert', { secret: list.renewedSecret, calendarId: 'primary@gmail.com', event: { summary: 'Plan', start: { dateTime: '2026-11-06T09:00:00Z' }, end: { dateTime: '2026-11-06T10:00:00Z' }, attendees: [{ email: 'ann@acme.dk' }], somethingElse: 'dropped' } });
assert.equal(inserted.event.id, 'g2');
const post = seen.find((s) => s.method === 'POST' && s.path.includes('/events'))!;
assert.match(post.path, /sendUpdates=none/, 'Google never sends invitations: LiferOS does, from the person’s mailbox');
assert.ok(!post.body.includes('somethingElse'), 'only plain event fields reach Google');

// A refused sign-in is said as one, as data.
const old = await handleGoogleAction('meet', { secret: { ...done.secret, accessToken: 'nope', expiresAt: Date.now() + 3_600_000 } });
assert.equal(old.ok, false);
assert.equal(old.kind, 'sign-in');

// Only an id reaches Google's address.
await assert.rejects(handleGoogleAction('events', { secret: done.secret, calendarId: '../../users/someone' }), /isn’t a Google calendar id/);

// ---- Google Docs (Drive) ----
// Docs is asked for only when wanted, and alone when Calendar isn't.
const withDocs = new URL((await handleGoogleAction('oauth-start', { clientId: 'my-app', redirectUri: 'http://localhost:5175/', drive: true })).url).searchParams.get('scope')!;
assert.equal(withDocs, [...SCOPES, ...DRIVE_SCOPES].join(' '));
const docsOnly = new URL((await handleGoogleAction('oauth-start', { clientId: 'my-app', redirectUri: 'http://localhost:5175/', drive: true, calendar: false })).url).searchParams.get('scope')!;
assert.equal(docsOnly, ['openid', 'email', ...DRIVE_SCOPES].join(' '));
assert.ok(!docsOnly.includes('calendar'), 'Docs alone asks for no calendar');

const secret = { ...done.secret, accessToken: token, expiresAt: Date.now() + 3_600_000 };
const files = await handleGoogleAction('drive-files', { secret, kind: 'document', query: "it's" });
assert.equal(files.files[0].name, 'Plan');
assert.equal(files.files[0].owner, 'you');
assert.equal(files.files[0].google, true);
const listed = seen.filter((s) => s.path.startsWith('/drive/files?')).pop()!;
assert.ok(!decodeURIComponent(listed.path).includes("it's"), 'a quote in the words never reaches the query');

const read = await handleGoogleAction('drive-read', { secret, fileId: 'doc-abcdefghij1', kind: 'document' });
assert.equal(read.name, 'Plan');
assert.equal(Buffer.from(read.data, 'base64').toString(), 'PK-a-word-file', 'the Doc comes as the Word file Google makes');
const wrongKind = await handleGoogleAction('drive-read', { secret, fileId: 'doc-abcdefghij1', kind: 'spreadsheet' });
assert.equal(wrongKind.ok, false);
assert.match(wrongKind.message, /Google Doc, not a Sheet/);
const tooBig = await handleGoogleAction('drive-read', { secret, fileId: 'doc-abcdefghij1', kind: 'document', maxBytes: 1 });
assert.equal(tooBig.ok, true, 'the smallest cap still takes a small file (it is at least 256 KB)');
await assert.rejects(handleGoogleAction('drive-read', { secret, fileId: '../../x', kind: 'document' }), /isn’t a Google Docs or Sheets file/);

const word = Buffer.from('PK-the-page-as-word').toString('base64');
const made = await handleGoogleAction('drive-write', { secret, kind: 'document', name: 'My page', data: word });
assert.equal(made.id, 'new-abcdefghij1');
assert.equal(made.updated, false);
const up = uploads[uploads.length - 1];
assert.equal(up.method, 'POST');
assert.equal(up.metadata.mimeType, 'application/vnd.google-apps.document', 'Drive is asked to make a Google Doc of it');
assert.equal(up.metadata.name, 'My page');
assert.equal(up.mediaType, DOCX);
assert.equal(up.media, 'PK-the-page-as-word');

const updated = await handleGoogleAction('drive-write', { secret, kind: 'document', name: 'My page', data: word, fileId: 'kept-abcdefghij' });
assert.equal(updated.updated, true);
assert.equal(uploads[uploads.length - 1].method, 'PATCH');
assert.equal(uploads[uploads.length - 1].metadata.mimeType, undefined, 'an update keeps the file a Google Doc');

const remade = await handleGoogleAction('drive-write', { secret, kind: 'document', name: 'My page', data: word, fileId: 'gone-abcdefghij' });
assert.equal(remade.id, 'new-abcdefghij1', 'a copy that went is made again');
assert.equal(remade.updated, false);

driveMode = 'no-scope';
const noScope = await handleGoogleAction('drive-files', { secret, kind: 'document' });
assert.equal(noScope.ok, false);
assert.equal(noScope.needsDrive, true);
assert.match(noScope.message, /isn’t allowed for LiferOS yet/);
driveMode = 'api-off';
const apiOff = await handleGoogleAction('drive-files', { secret, kind: 'document' });
assert.match(apiOff.message, /Turn on the Google Drive API/);
driveMode = 'ok';

server.close();
console.log(`${seen.length} requests to a stand-in Google`);
process.exit(0);
