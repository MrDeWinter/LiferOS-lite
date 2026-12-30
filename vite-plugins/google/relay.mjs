// LiferOS's Google relay: the person's Google calendars and Google Meet links, through the person's own Google Cloud
// app (its Client ID and secret are theirs, kept in their browser like every other key). It signs in with OAuth
// (PKCE), renews the sign-in when it's about to run out (handing the renewed one back with every answer, as the
// social relay does), and passes on only these calls: the person's calendar list, a calendar's events (with Google's
// sync tokens, so only what changed comes back), adding, changing and removing an event, and making a Meet link
// (Google Meet's own API, so a link needs no Google Calendar event); and, once the person allows Google Docs, their
// Google Docs and Sheets: listing them, reading one as a Word or Excel file for the page to open, and writing a page
// to Google Drive as a Word or Excel file that Drive turns into a Google Doc or Sheet. Nothing is stored here.
//
// Written from Google's public documentation: OAuth 2.0 for web server and installed apps, the Calendar API v3 and
// the Meet REST API v2, and the Drive API v3. Served at /api/liferos/google/<action> by vite-plugins/googleRelay.mjs on the desktop and by
// netlify/functions/google.mjs on the website.

import { call, endpointOf, formBody, outcome, pkcePair, reasonOf, refusal, stateFor, text } from '../social/common.mjs';

export class GoogleError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** What LiferOS asks the person to allow: who they are, their calendars' events, their calendar list, Meet links. */
export const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/meetings.space.created',
];

/**
 * Asked for only when the person first opens or saves a Google Doc from the Workspace: to read the Docs and Sheets
 * they pick (read-only), and to make and update the copies LiferOS writes (drive.file reaches only those).
 */
export const DRIVE_SCOPES = ['https://www.googleapis.com/auth/drive.readonly', 'https://www.googleapis.com/auth/drive.file'];

const DOC_MIME = 'application/vnd.google-apps.document';
const SHEET_MIME = 'application/vnd.google-apps.spreadsheet';
const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** The most a file read or written through the relay may be (the website's functions answer about 6 MB, and say so). */
const MAX_FILE_BYTES = 15 * 1024 * 1024;

const AUTH = () => endpointOf('google', 'auth', 'https://accounts.google.com/o/oauth2/v2/auth');
const TOKEN = () => endpointOf('google', 'token', 'https://oauth2.googleapis.com/token');
const USERINFO = () => endpointOf('google', 'userinfo', 'https://openidconnect.googleapis.com/v1/userinfo');
const CALENDAR = () => endpointOf('google', 'calendar', 'https://www.googleapis.com/calendar/v3');
const MEET = () => endpointOf('google', 'meet', 'https://meet.googleapis.com/v2');
const DRIVE = () => endpointOf('google', 'drive', 'https://www.googleapis.com/drive/v3');
const DRIVE_UPLOAD = () => endpointOf('google', 'driveUpload', 'https://www.googleapis.com/upload/drive/v3');

/** A sign-in renewed when less than this is left of it. */
const RENEW_BEFORE_MS = 2 * 60 * 1000;
const MAX_PAGES = 12;

function oauthStart(body) {
  const clientId = text(body?.clientId, 300).trim();
  if (!clientId) throw new GoogleError('Add your Google app’s Client ID first.');
  let redirect;
  try {
    redirect = new URL(text(body?.redirectUri, 500));
  } catch {
    throw new GoogleError('LiferOS’s own address isn’t known to the relay.');
  }
  // The social relay's door takes the answer back to the page (its state names Google).
  const state = stateFor('google');
  const { verifier, challenge } = pkcePair();
  const url = new URL(AUTH());
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirect.href,
    response_type: 'code',
    // Calendar's scopes unless only Docs is asked for, and Docs' when asked for. Google keeps what was allowed before.
    scope: [...(body?.calendar === false ? ['openid', 'email'] : SCOPES), ...(body?.drive ? DRIVE_SCOPES : [])].join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();
  return { ok: true, url: url.href, state, verifier };
}

async function tokenCall(fields) {
  const got = await call(TOKEN(), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: formBody(fields) });
  return got;
}

async function oauthFinish(body) {
  const clientId = text(body?.clientId, 300).trim();
  const clientSecret = text(body?.clientSecret, 300).trim();
  const code = text(body?.code, 2000).trim();
  if (!clientId || !clientSecret) throw new GoogleError('Add your Google app’s Client ID and Client secret first.');
  if (!code) throw new GoogleError('Google sent no code back. Try signing in again.');
  const got = await tokenCall({ grant_type: 'authorization_code', code, client_id: clientId, client_secret: clientSecret, redirect_uri: text(body?.redirectUri, 500), code_verifier: text(body?.verifier, 200) });
  if (got.status !== 200 || !got.json?.access_token) throw new GoogleError(`Google didn’t sign you in: ${reasonOf(got.json) || `it answered ${got.status}`}.`, 401);
  if (!got.json.refresh_token) throw new GoogleError('Google gave no lasting sign-in. Remove LiferOS at myaccount.google.com/permissions and sign in again.', 401);
  const granted = String(got.json.scope ?? '').split(' ');
  const secret = { clientId, clientSecret, accessToken: got.json.access_token, refreshToken: got.json.refresh_token, expiresAt: Date.now() + Number(got.json.expires_in ?? 3600) * 1000 };
  const me = await call(USERINFO(), { headers: { Authorization: `Bearer ${secret.accessToken}` } });
  return {
    ok: true,
    secret,
    email: text(me.json?.email, 200) || 'Google account',
    name: text(me.json?.name, 200) || undefined,
    calendar: granted.includes('https://www.googleapis.com/auth/calendar.events'),
    meet: granted.includes('https://www.googleapis.com/auth/meetings.space.created'),
    drive: DRIVE_SCOPES.every((scope) => granted.includes(scope)),
  };
}

/** The sign-in, renewed first when it's about to run out. */
async function fresh(secret) {
  if (!secret?.accessToken || !secret?.refreshToken) throw outcome('sign-in', 'Google isn’t connected. Connect it in Settings → Calendar.');
  if (Number(secret.expiresAt ?? 0) - Date.now() > RENEW_BEFORE_MS) return { secret, renewed: false };
  const got = await tokenCall({ grant_type: 'refresh_token', refresh_token: secret.refreshToken, client_id: secret.clientId, client_secret: secret.clientSecret });
  if (got.status !== 200 || !got.json?.access_token) {
    if (got.status === 400 || got.status === 401) throw outcome('sign-in', 'Google no longer accepts LiferOS’s sign-in (it was removed, or the app is in testing and its week ran out). Connect Google again in Settings → Calendar.');
    throw refusal(got.status, got.response, reasonOf(got.json), 'Google');
  }
  return { secret: { ...secret, accessToken: got.json.access_token, expiresAt: Date.now() + Number(got.json.expires_in ?? 3600) * 1000 }, renewed: true };
}

/** One Google request with a fresh sign-in; the renewed sign-in comes back with the answer (and with a refusal). */
async function withGoogle(secret, run) {
  let renewedSecret;
  try {
    const got = await fresh(secret);
    if (got.renewed) renewedSecret = got.secret;
    const result = await run(got.secret.accessToken);
    return renewedSecret ? { ...result, renewedSecret } : result;
  } catch (error) {
    if (error?.outcome) return { ...error.outcome, ...(renewedSecret ? { renewedSecret } : {}) };
    throw error;
  }
}

const authed = (token, init = {}) => ({ ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers ?? {}) } });

function google(status, got) {
  if (status >= 200 && status < 300) return null;
  return refusal(status, got.response, reasonOf(got.json), 'Google', { signIn: [401] });
}

/** A calendar id or event id as Google writes them (letters, digits and a few signs), so nothing else reaches its address. */
const idOf = (v, what) => {
  const s = text(v, 300).trim();
  if (!s || !/^[A-Za-z0-9@._#:-]+$/.test(s)) throw new GoogleError(`That isn’t a Google ${what} id.`);
  return encodeURIComponent(s);
};

async function calendars(body) {
  return withGoogle(body?.secret, async (token) => {
    const got = await call(`${CALENDAR()}/users/me/calendarList?minAccessRole=reader&maxResults=100`, authed(token));
    const bad = google(got.status, got);
    if (bad) throw bad;
    return {
      ok: true,
      calendars: (got.json?.items ?? []).map((c) => ({ id: c.id, name: text(c.summaryOverride ?? c.summary, 200), primary: Boolean(c.primary), color: text(c.backgroundColor, 20), writable: c.accessRole === 'owner' || c.accessRole === 'writer', timeZone: text(c.timeZone, 80) })),
    };
  });
}

/**
 * A calendar's events: everything from `timeMin` the first time, then only what changed since the sync token.
 * Google answering 410 means the token is too old: `fullResync` asks the page to start over.
 */
async function events(body) {
  const calendarId = idOf(body?.calendarId, 'calendar');
  return withGoogle(body?.secret, async (token) => {
    const items = [];
    let pageToken;
    let nextSyncToken;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const query = new URLSearchParams({ maxResults: '250', showDeleted: 'true', singleEvents: 'false' });
      if (body?.syncToken) query.set('syncToken', text(body.syncToken, 1000));
      else if (body?.timeMin) query.set('timeMin', new Date(body.timeMin).toISOString());
      if (pageToken) query.set('pageToken', pageToken);
      const got = await call(`${CALENDAR()}/calendars/${calendarId}/events?${query}`, authed(token));
      if (got.status === 410) return { ok: true, fullResync: true, items: [] };
      const bad = google(got.status, got);
      if (bad) throw bad;
      items.push(...(got.json?.items ?? []));
      pageToken = got.json?.nextPageToken;
      nextSyncToken = got.json?.nextSyncToken ?? nextSyncToken;
      if (!pageToken) break;
    }
    return { ok: true, items, nextSyncToken, more: Boolean(pageToken) };
  });
}

/** What of an event LiferOS sends Google (only plain fields; Google keeps the rest). */
function eventBody(e) {
  const out = {};
  for (const key of ['summary', 'description', 'location', 'start', 'end', 'recurrence', 'attendees', 'reminders', 'transparency', 'visibility', 'status', 'iCalUID', 'conferenceData', 'originalStartTime', 'recurringEventId', 'sequence', 'extendedProperties']) {
    if (e?.[key] !== undefined) out[key] = e[key];
  }
  return out;
}

async function insert(body) {
  const calendarId = idOf(body?.calendarId, 'calendar');
  return withGoogle(body?.secret, async (token) => {
    // sendUpdates=none: LiferOS sends its own invitations from the person's mailbox.
    const got = await call(`${CALENDAR()}/calendars/${calendarId}/events?sendUpdates=none&conferenceDataVersion=1`, authed(token, { method: 'POST', body: JSON.stringify(eventBody(body?.event)) }));
    // The same UID already there (made by an invitation Google read itself): imported instead, which keeps it once.
    if (got.status === 409) {
      const imported = await call(`${CALENDAR()}/calendars/${calendarId}/events/import?conferenceDataVersion=1`, authed(token, { method: 'POST', body: JSON.stringify(eventBody(body?.event)) }));
      const bad = google(imported.status, imported);
      if (bad) throw bad;
      return { ok: true, event: imported.json };
    }
    const bad = google(got.status, got);
    if (bad) throw bad;
    return { ok: true, event: got.json };
  });
}

async function patch(body) {
  const calendarId = idOf(body?.calendarId, 'calendar');
  const eventId = idOf(body?.eventId, 'event');
  return withGoogle(body?.secret, async (token) => {
    const got = await call(`${CALENDAR()}/calendars/${calendarId}/events/${eventId}?sendUpdates=none&conferenceDataVersion=1`, authed(token, { method: 'PATCH', body: JSON.stringify(eventBody(body?.event)) }));
    if (got.status === 404 || got.status === 410) return { ok: true, gone: true };
    const bad = google(got.status, got);
    if (bad) throw bad;
    return { ok: true, event: got.json };
  });
}

async function remove(body) {
  const calendarId = idOf(body?.calendarId, 'calendar');
  const eventId = idOf(body?.eventId, 'event');
  return withGoogle(body?.secret, async (token) => {
    const got = await call(`${CALENDAR()}/calendars/${calendarId}/events/${eventId}?sendUpdates=none`, authed(token, { method: 'DELETE' }));
    if (got.status === 404 || got.status === 410 || got.status === 204 || got.status === 200) return { ok: true };
    const bad = google(got.status, got);
    if (bad) throw bad;
    return { ok: true };
  });
}

/** A Google Meet link of the person's own (a meeting space), without a calendar event. */
async function meet(body) {
  return withGoogle(body?.secret, async (token) => {
    const got = await call(`${MEET()}/spaces`, authed(token, { method: 'POST', body: JSON.stringify({}) }));
    if (got.status === 403) throw outcome('rejected', 'Google didn’t allow LiferOS to make a Meet link: turn on the Google Meet REST API in your Google Cloud project, then connect Google again.');
    const bad = google(got.status, got);
    if (bad) throw bad;
    const uri = text(got.json?.meetingUri, 300);
    if (!/^https:\/\/meet\.google\.com\//.test(uri)) throw outcome('temporary', 'Google answered without a Meet link. Try again.');
    return { ok: true, url: uri, code: text(got.json?.meetingCode, 40), name: text(got.json?.name, 100) };
  });
}

// ---- Google Docs and Sheets ---------------------------------------------------------------------------------------

/** Google's refusal of a Drive call, in words: the API not turned on, Docs not allowed yet, or the file not there. */
function driveRefusal(got) {
  const said = JSON.stringify(got.json ?? {});
  if (got.status === 403) {
    if (/has not been used|is disabled|accessNotConfigured|SERVICE_DISABLED/i.test(said))
      return outcome('rejected', 'Turn on the Google Drive API in your Google Cloud project (APIs & Services → Library → Google Drive API), then try again.');
    if (/insufficient|ACCESS_TOKEN_SCOPE/i.test(said)) {
      const error = outcome('rejected', 'Google Docs isn’t allowed for LiferOS yet: allow it, then try again.');
      error.outcome.needsDrive = true;
      return error;
    }
    const reason = reasonOf(got.json);
    return outcome('rejected', 'Google refused it' + (reason ? ': ' + text(reason, 300) : '') + '.');
  }
  if (got.status === 404) return outcome('rejected', 'Google has no file there that you can open (it may have been deleted, or not shared with this Google account).');
  return google(got.status, got) ?? outcome('temporary', 'Google didn’t answer as expected. Try again.');
}

/** A Drive file id as Google writes them. */
const fileIdOf = (v) => {
  const s = text(v, 200).trim();
  if (!/^[A-Za-z0-9_-]{10,}$/.test(s)) throw new GoogleError('That isn’t a Google Docs or Sheets file.');
  return s;
};

const capOf = (body) => Math.max(256 * 1024, Math.min(MAX_FILE_BYTES, Number(body?.maxBytes) || MAX_FILE_BYTES));
const tooBig = (cap) => outcome('rejected', 'That file is more than ' + Math.round(cap / 1024 / 1024) + ' MB, too big to bring across here.');

/** The person's Google Docs (or Sheets), newest first, or those whose name has the words. */
async function driveFiles(body) {
  const kind = body?.kind === 'spreadsheet' ? 'spreadsheet' : 'document';
  return withGoogle(body?.secret, async (token) => {
    const words = text(body?.query, 100).trim().replace(/['\\]/g, ' ');
    const mimes = kind === 'spreadsheet' ? [SHEET_MIME, XLSX_MIME] : [DOC_MIME, DOCX_MIME];
    const q = '(' + mimes.map((m) => "mimeType='" + m + "'").join(' or ') + ') and trashed=false' + (words ? " and name contains '" + words + "'" : '');
    const query = new URLSearchParams({
      q,
      pageSize: '40',
      orderBy: words ? 'name' : 'modifiedTime desc',
      fields: 'files(id,name,mimeType,modifiedTime,webViewLink,owners(displayName,me))',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    const got = await call(DRIVE() + '/files?' + query, authed(token));
    if (got.status !== 200) throw driveRefusal(got);
    return {
      ok: true,
      files: (got.json?.files ?? []).map((f) => ({
        id: text(f.id, 200),
        name: text(f.name, 300) || 'Untitled',
        google: f.mimeType === DOC_MIME || f.mimeType === SHEET_MIME,
        modifiedAt: text(f.modifiedTime, 40),
        url: text(f.webViewLink, 500),
        owner: f.owners?.[0]?.me ? 'you' : text(f.owners?.[0]?.displayName, 200),
      })),
    };
  });
}

/** One Doc as a Word file (or one Sheet as an Excel file), or the Word or Excel file itself when that's what it is. */
async function driveRead(body) {
  const fileId = fileIdOf(body?.fileId);
  const cap = capOf(body);
  const wantSheet = body?.kind === 'spreadsheet';
  return withGoogle(body?.secret, async (token) => {
    const meta = await call(DRIVE() + '/files/' + fileId + '?fields=id,name,mimeType,size,webViewLink&supportsAllDrives=true', authed(token));
    if (meta.status !== 200) throw driveRefusal(meta);
    const mime = meta.json?.mimeType;
    let url;
    let type;
    if (mime === DOC_MIME || mime === SHEET_MIME) {
      if ((mime === SHEET_MIME) !== wantSheet) throw outcome('rejected', wantSheet ? 'That’s a Google Doc, not a Sheet: open it from a document.' : 'That’s a Google Sheet, not a Doc: open it from a spreadsheet.');
      type = wantSheet ? XLSX_MIME : DOCX_MIME;
      url = DRIVE() + '/files/' + fileId + '/export?mimeType=' + encodeURIComponent(type);
    } else if (mime === DOCX_MIME || mime === XLSX_MIME) {
      if ((mime === XLSX_MIME) !== wantSheet) throw outcome('rejected', 'That file is the other kind (a document or a sheet).');
      if (Number(meta.json?.size ?? 0) > cap) throw tooBig(cap);
      type = mime;
      url = DRIVE() + '/files/' + fileId + '?alt=media&supportsAllDrives=true';
    } else throw outcome('rejected', 'LiferOS opens Google Docs and Sheets, and Word and Excel files kept in Drive. That file is something else.');
    const got = await call(url, { ...authed(token), timeout: 60_000 });
    if (got.status !== 200) throw driveRefusal(got);
    const bytes = Buffer.from(await got.response.arrayBuffer());
    if (bytes.length > cap) throw tooBig(cap);
    return { ok: true, name: text(meta.json?.name, 300) || 'Untitled', type, url: text(meta.json?.webViewLink, 500), data: bytes.toString('base64') };
  });
}

/**
 * A page written to Google Drive as a Word or Excel file, which Drive turns into a Google Doc or Sheet; or, given the
 * id of the copy written before, that copy's content replaced (Drive converts it the same way). Answers its address.
 */
async function driveWrite(body) {
  const kind = body?.kind === 'spreadsheet' ? 'spreadsheet' : 'document';
  const name = text(body?.name, 300).trim() || 'Untitled';
  const bytes = Buffer.from(String(body?.data ?? ''), 'base64');
  if (!bytes.length) throw new GoogleError('There was nothing to send to Google.');
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, ...tooBig(MAX_FILE_BYTES).outcome };
  const media = kind === 'spreadsheet' ? XLSX_MIME : DOCX_MIME;
  const target = kind === 'spreadsheet' ? SHEET_MIME : DOC_MIME;
  return withGoogle(body?.secret, async (token) => {
    const boundary = 'liferos-' + Math.random().toString(36).slice(2);
    const send = (method, url, metadata) => {
      const head = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(metadata) + '\r\n--' + boundary + '\r\nContent-Type: ' + media + '\r\n\r\n';
      const multipart = Buffer.concat([Buffer.from(head), bytes, Buffer.from('\r\n--' + boundary + '--')]);
      return call(url, { method, headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'multipart/related; boundary=' + boundary }, body: multipart, timeout: 90_000 });
    };
    const fields = 'fields=id,name,webViewLink&supportsAllDrives=true';
    let got = null;
    if (body?.fileId) {
      got = await send('PATCH', DRIVE_UPLOAD() + '/files/' + fileIdOf(body.fileId) + '?uploadType=multipart&' + fields, { name });
      // The copy is gone (deleted, or this Google account can't change it): a new one is made instead.
      if (got.status === 404 || (got.status === 403 && !/insufficient|has not been used|is disabled|SERVICE_DISABLED/i.test(JSON.stringify(got.json ?? {})))) got = null;
    }
    const updated = Boolean(got);
    if (!got) got = await send('POST', DRIVE_UPLOAD() + '/files?uploadType=multipart&' + fields, { name, mimeType: target });
    if (got.status !== 200) throw driveRefusal(got);
    const id = text(got.json?.id, 200);
    const url = text(got.json?.webViewLink, 500) || 'https://docs.google.com/' + (kind === 'spreadsheet' ? 'spreadsheets' : 'document') + '/d/' + id + '/edit';
    return { ok: true, id, url, updated };
  });
}

export const ACTIONS = {
  'oauth-start': oauthStart,
  'oauth-finish': oauthFinish,
  calendars,
  events,
  insert,
  patch,
  delete: remove,
  meet,
  'drive-files': driveFiles,
  'drive-read': driveRead,
  'drive-write': driveWrite,
};

export async function handleGoogleAction(action, body) {
  const run = ACTIONS[action];
  if (!run) throw new GoogleError('LiferOS’s Google relay doesn’t do that.', 404);
  try {
    return await run(body);
  } catch (error) {
    if (error?.outcome) return { ok: false, ...error.outcome };
    throw error;
  }
}
