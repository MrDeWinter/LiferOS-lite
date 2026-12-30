// Mail's relay on the website: the same module as the desktop app's (vite-plugins/mail/relay.mjs), at the same
// address. Each request carries the mailbox's settings and password from the person's own browser; nothing is
// stored, and every connection is closed when the request ends (a function is frozen between requests).

import { closeAllConnections, handleMailAction } from '../../vite-plugins/mail/relay.mjs';
import { admit, reply } from '../lib/liferos.mjs';

const PREFIX = '/api/liferos/mail/';
// Netlify takes about 6 MB a request and gives back about 6 MB: a little under, for the headers and the JSON around it.
const MAX_REQUEST_BYTES = 5.5 * 1024 * 1024;
const MAX_FILE_BYTES = 5.5 * 1024 * 1024;

export default async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Mail requests are sent with POST.' });
  const gate = await admit(request, { what: 'mail relay', perMinute: 300 });
  if (gate.response) return gate.response;

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_REQUEST_BYTES) return reply(413, { error: 'That’s too much to send in one email from the website. Send big files from the desktop app, or share a link.' });
  let body;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    return reply(400, { error: 'The mail request wasn’t readable.' });
  }

  const action = new URL(request.url).pathname.slice(PREFIX.length);
  try {
    const result = await handleMailAction(action, body);
    if (result.binary) {
      if (result.binary.length > MAX_FILE_BYTES) return reply(413, { error: 'This file is too big to open on the website. Open it in the desktop app or your mail app.' });
      return new Response(result.binary, {
        status: 200,
        headers: {
          'content-type': 'application/octet-stream',
          'cache-control': 'no-store',
          'x-mail-file-name': encodeURIComponent(result.name),
          'x-mail-file-type': result.type,
        },
      });
    }
    return reply(result.status, result.json);
  } finally {
    closeAllConnections();
  }
};

export const config = { path: '/api/liferos/mail/*' };
