// The window recovers from a LiferOS server that wasn't answering yet when it opened (2026-12-03: after a cold boot the
// window asked once for the person's AI connections, the ask failed, and it never asked again, so every agent was told
// "LiferOS isn't open" until a reload; the logo, asked for at the same moment, stayed a broken picture).
//
// LiferOS's own page (a Vite dev server on a spare port, no server parts) with stand-ins for the connector's `list`
// and `work` and for the logo, which fail at first and answer later. Run: npm run test:desktop:recovers
import path from 'node:path';
import { createServer } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { gevShellPlugin } from '../../vite-plugins/gevShell.mjs';
import { gevContainerUnitsPlugin } from '../../vite-plugins/gevContainerUnits.mjs';
import { ROOT, CHROME, TEST_PERSON, check, finish, puppeteer, sleep } from '../helpers.mjs';

const PORT = 5179;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const FAIL_LISTS = 3;
const FAIL_LOGOS = 2;
const seen = { lists: 0, works: 0, logos: 0 };

/** Stand-ins: the first asks fail as a server still starting does (an HTML error page, no JSON), later ones answer. */
const standIns = {
  name: 'liferos-test-standins',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = (req.url ?? '').split('?')[0];
      if (url === '/api/liferos/connector/list') {
        seen.lists += 1;
        if (seen.lists <= FAIL_LISTS) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'text/html');
          return res.end('<!doctype html><title>Starting</title>');
        }
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ connections: [{ id: 'con-test', name: 'Test agent', app: 'other', actsFor: TEST_PERSON }], mcpUrl: `${ORIGIN}/api/liferos/mcp`, windowSeen: null }));
      }
      if (url === '/api/liferos/connector/work') {
        seen.works += 1;
        // A long wait with no work, as the real one does (shortened).
        setTimeout(() => {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ jobs: [] }));
        }, 1500);
        return;
      }
      if (url === '/liferos-logo.svg') {
        seen.logos += 1;
        if (seen.logos <= FAIL_LOGOS) {
          res.statusCode = 503;
          return res.end();
        }
      }
      next();
    });
  },
};

const server = await createServer({
  configFile: false,
  root: ROOT,
  mode: 'development',
  logLevel: 'error',
  plugins: [standIns, react(), tailwindcss(), gevShellPlugin(), gevContainerUnitsPlugin()],
  resolve: { alias: { '@': path.join(ROOT, 'src') } },
  optimizeDeps: { exclude: ['@huggingface/transformers', 'kokoro-js'] },
  worker: { format: 'es' },
  server: { port: PORT, strictPort: true, host: '127.0.0.1', watch: { ignored: ['**/*.md', '**/tests/.out/**', '**/core/**', '**/skills/**'] } },
});
await server.listen();

const browser = await puppeteer().launch({ executablePath: CHROME, headless: true, args: ['--no-first-run'] });
try {
  const page = await browser.newPage();
  await page.evaluateOnNewDocument((me) => {
    if (sessionStorage.getItem('liferos.test.seeded')) return;
    sessionStorage.setItem('liferos.test.seeded', 'yes');
    sessionStorage.setItem('liferos.stayLocal', 'yes');
    localStorage.setItem('liferos.people.v1', JSON.stringify({ people: [{ id: me, name: 'Sam Carter', role: '', title: '', avatar: '🦊', color: 'violet', setUp: true }], activeId: me }));
  }, TEST_PERSON);
  // The first load waits for Vite to prepare the dependencies.
  await page.goto(ORIGIN, { waitUntil: 'domcontentloaded', timeout: 240_000 });
  await page.waitForSelector('.app-sidebar', { timeout: 180_000 });

  // The connections: asked again after the failed asks, then the window asks for work.
  const started = Date.now();
  while (seen.works === 0 && Date.now() - started < 45_000) await sleep(250);
  check(seen.lists > FAIL_LISTS, 'the connections are asked for again after failed asks', `${seen.lists} asks`);
  check(seen.works > 0, 'and the window then takes its agents’ calls', `${seen.works} asks for work after ${Math.round((Date.now() - started) / 1000)} s`);

  // The logo: asked again until it loads.
  let drawn = false;
  for (let i = 0; i < 40 && !drawn; i++) {
    drawn = await page.evaluate(() => {
      const img = document.querySelector('.app-sidebar img.app-logo');
      return Boolean(img && img.complete && img.naturalWidth > 0);
    });
    if (!drawn) await sleep(500);
  }
  check(drawn && seen.logos > FAIL_LOGOS, 'a logo that failed to load is asked for again and drawn', `${seen.logos} asks`);
} finally {
  await browser.close();
  await server.close();
}
finish();
