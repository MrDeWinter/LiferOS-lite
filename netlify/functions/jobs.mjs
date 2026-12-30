// The job search's source (freehire) on the website: the same module as the desktop app's
// (vite-plugins/jobs/freehire.mjs), at the same address. Only for people signed in to this LiferOS, so the website
// isn't an open proxy.

import { FREEHIRE_PREFIX, freehireRequest } from '../../vite-plugins/jobs/freehire.mjs';
import { admit, reply } from '../lib/liferos.mjs';

export default async (request) => {
  if (request.method !== 'GET') return reply(405, { error: 'Only reading jobs is supported.' });
  const gate = await admit(request, { what: 'job search', perMinute: 120 });
  if (gate.response) return gate.response;
  const url = new URL(request.url);
  const answer = await freehireRequest(`${url.pathname.slice(FREEHIRE_PREFIX.length)}${url.search}`);
  return new Response(answer.body, { status: answer.status, headers: { ...answer.headers, 'cache-control': 'no-store' } });
};

export const config = { path: '/api/liferos/jobs/freehire/*' };
