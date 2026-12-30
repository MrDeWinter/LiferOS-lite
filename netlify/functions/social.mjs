// The social relay for the website: the same module as the desktop app's (vite-plugins/social/relay.mjs), at the
// same address. An account's sign-in comes with each request from the person's own browser and is only passed on
// to that account's own server.

import { handleSocialAction, SocialError } from '../../vite-plugins/social/relay.mjs';
import { admit, reply } from '../lib/liferos.mjs';

const PREFIX = '/api/liferos/social/';
// Netlify takes about 6 MB a request: a message's pictures are shrunk by the page to fit.
const MAX_REQUEST_BYTES = 5.5 * 1024 * 1024;

export default async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Social requests are sent with POST.' });
  const gate = await admit(request, { what: 'social relay', perMinute: 120 });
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
    return reply(200, await handleSocialAction(action, body));
  } catch (error) {
    if (error instanceof SocialError) return reply(error.status, { error: error.message });
    console.error('[social relay]', error);
    return reply(500, { error: 'Something went wrong in LiferOS’s social relay.' });
  }
};

export const config = { path: '/api/liferos/social/*' };
