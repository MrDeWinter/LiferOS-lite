// Setting up Odin's price forecasts from inside LiferOS: where it stands (/api/liferos/forecast/status) and starting the
// set-up (/api/liferos/forecast/install). The work is vite-plugins/forecasting/installer.mjs. Only LiferOS's own pages on
// this computer may ask: it downloads and installs software.

import { forecastStatus, startForecastInstall } from './forecasting/installer.mjs';

const PREFIX = '/api/liferos/forecast/';

export function forecastingPlugin() {
  return {
    name: 'liferos-forecasting',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(PREFIX)) return next();
        const reply = (status, json) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(json));
        };
        if (req.method !== 'POST') return reply(405, { error: 'These are asked with POST.' });
        let sameOrigin = false;
        try {
          sameOrigin = Boolean(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin) return reply(403, { error: 'Only LiferOS itself can set up forecasting.' });
        const action = req.url.slice(PREFIX.length).split('?')[0];
        if (action === 'status') return reply(200, forecastStatus());
        if (action === 'install') return reply(200, startForecastInstall());
        reply(404, { error: 'LiferOS doesn’t know that request.' });
      });
    },
  };
}
