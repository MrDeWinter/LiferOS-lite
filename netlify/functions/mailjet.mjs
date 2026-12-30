// The Mailjet relay for CRM campaigns on the website: the same module as the desktop app's
// (vite-plugins/mailjet/relay.mjs), at the same address. The Mailjet keys come with each request from the sender's
// own browser and are only passed on to Mailjet.

import { handleMailjetAction, MailjetError } from '../../vite-plugins/mailjet/relay.mjs';
import { admit, reply } from '../lib/liferos.mjs';

const PREFIX = '/api/liferos/mailjet/';
const MAX_REQUEST_BYTES = 5.5 * 1024 * 1024;

export default async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'Mailjet requests are sent with POST.' });
  const gate = await admit(request, { what: 'Mailjet relay', perMinute: 120 });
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
    return reply(200, await handleMailjetAction(action, body));
  } catch (error) {
    if (error instanceof MailjetError) return reply(error.status, { error: error.message });
    console.error('[mailjet relay]', error);
    return reply(500, { error: 'Something went wrong in LiferOS’s Mailjet relay.' });
  }
};

export const config = { path: '/api/liferos/mailjet/*' };
