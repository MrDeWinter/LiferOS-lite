// The Google relay for the website: the same module as the desktop app's (vite-plugins/google/relay.mjs), at the same
// address. The person's own Google app and sign-in come with each request from their browser and are only passed to
// Google.

import { GoogleError, handleGoogleAction } from '../../vite-plugins/google/relay.mjs';
import { admit, reply } from '../lib/liferos.mjs';

const PREFIX = '/api/liferos/google/';
// A page sent to Google Docs travels whole; Netlify takes about 6 MB a request.
const MAX_REQUEST_BYTES = 5.5 * 1024 * 1024;

export default async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Google requests are sent with POST.' });
  const gate = await admit(request, { what: 'Google relay', perMinute: 240 });
  if (gate.response) return gate.response;

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_REQUEST_BYTES) return reply(413, { error: 'That’s too much to send in one go.' });
  let body;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    return reply(400, { error: 'LiferOS sent the relay something it couldn’t read.' });
  }

  const action = new URL(request.url).pathname.slice(PREFIX.length);
  try {
    return reply(200, await handleGoogleAction(action, body));
  } catch (error) {
    if (error instanceof GoogleError) return reply(error.status, { error: error.message });
    console.error('[google relay]', error);
    return reply(500, { error: 'Something went wrong in LiferOS’s Google relay.' });
  }
};

export const config = { path: '/api/liferos/google/*' };
