// Job sources for the CRM's job search, served from LiferOS's own address: freehire's public API through
// vite-plugins/jobs/freehire.mjs. The website serves the same module at the same path (netlify/functions/jobs.mjs).

import { FREEHIRE_PREFIX, freehireRequest } from './jobs/freehire.mjs';

export function jobSourcesPlugin() {
  return {
    name: 'liferos-job-sources',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(FREEHIRE_PREFIX)) return next();
        if (req.method !== 'GET') {
          res.statusCode = 405;
          res.end(JSON.stringify({ error: 'Only reading jobs is supported.' }));
          return;
        }
        const answer = await freehireRequest(req.url.slice(FREEHIRE_PREFIX.length));
        res.statusCode = answer.status;
        for (const [k, v] of Object.entries(answer.headers)) res.setHeader(k, v);
        res.end(answer.body);
      });
    },
  };
}
