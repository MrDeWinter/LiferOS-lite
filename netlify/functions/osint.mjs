// Investigations' look-ups for the website: the same module as the desktop app's (vite-plugins/osint/relay.mjs), at the
// same address. They reach only public places anyone can ask without signing in.

import { handleOsintAction, OsintError } from '../../vite-plugins/osint/relay.mjs';
import { admit, reply } from '../lib/liferos.mjs';

const PREFIX = '/api/liferos/osint/';

export default async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Look-ups are sent with POST.' });
  const gate = await admit(request, { what: 'look-ups', perMinute: 60 });
  if (gate.response) return gate.response;

  const text = await request.text();
  if (Buffer.byteLength(text) > 64 * 1024) return reply(413, { error: 'That’s too much to send in one go.' });
  let body;
  try {
    body = JSON.parse(text || '{}');
  } catch {
    return reply(400, { error: 'LiferOS sent the look-up something it couldn’t read.' });
  }

  try {
    return reply(200, await handleOsintAction(new URL(request.url).pathname.slice(PREFIX.length), body));
  } catch (error) {
    if (error instanceof OsintError) return reply(error.status, { error: error.message });
    console.error('[osint relay]', error);
    return reply(500, { error: 'Something went wrong in LiferOS’s look-ups.' });
  }
};

export const config = { path: '/api/liferos/osint/*' };
