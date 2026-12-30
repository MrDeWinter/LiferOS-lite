import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import cesium from 'vite-plugin-cesium';
import path from 'path';
import { gevShellPlugin } from './vite-plugins/gevShell.mjs';
import { gevContainerUnitsPlugin } from './vite-plugins/gevContainerUnits.mjs';
import { serverPlugins } from './vite-plugins/serverPlugins.mjs';
import { releaseRestartedServersPlugin } from './vite-plugins/releaseRestartedServers.mjs';
import { envFileNames } from './vite-plugins/background.mjs';

const gevRoot = path.resolve(__dirname, 'core/gods-eye-view');

export default defineConfig(({ mode }) => {
  // The website (Netlify, `vite build --mode web`): only what runs without a computer of yours (src/lib/edition.ts).
  // It reads no .env file (Netlify's own settings give it the online project), loads none of Odin's keys and
  // starts none of the desktop's servers; Odin's globe never loads there, so Cesium stays out of it.
  if (mode === 'web') {
    return {
      plugins: [react(), tailwindcss(), gevShellPlugin(), gevContainerUnitsPlugin()],
      envDir: path.resolve(__dirname, 'netlify/env'),
      resolve: { alias: { '@': path.resolve(__dirname, './src') } },
      optimizeDeps: { exclude: ['@huggingface/transformers', 'kokoro-js'] },
      worker: { format: 'es' },
      build: {
        rollupOptions: {
          input: { main: path.resolve(__dirname, 'index.html'), companion: path.resolve(__dirname, 'companion.html'), world: path.resolve(__dirname, 'world.html') },
          external: ['cesium'],
        },
      },
    };
  }

  // The desktop app's files (`vite build --mode desktop`, into dist-desktop; desktop/server.mjs serves them with
  // every server part). Like the website, it reads no .env file: whoever builds it passes the online project
  // (scripts/desktop.mjs from this computer's settings, the release from Netlify's), so a release never carries
  // a developer's project by accident. Odin's keys are read by the server when it runs, never built in.
  if (mode === 'desktop') {
    return {
      plugins: [react(), tailwindcss(), cesium(), gevShellPlugin(), gevContainerUnitsPlugin()],
      envDir: path.resolve(__dirname, 'netlify/env'),
      resolve: { alias: { '@': path.resolve(__dirname, './src') } },
      optimizeDeps: { exclude: ['@huggingface/transformers', 'kokoro-js'] },
      worker: { format: 'es' },
      build: {
        outDir: 'dist-desktop',
        rollupOptions: { input: { main: path.resolve(__dirname, 'index.html'), companion: path.resolve(__dirname, 'companion.html'), world: path.resolve(__dirname, 'world.html') } },
      },
    };
  }

  // God's Eye View's server-side provider proxies (OpenSky, CelesTrak, AIS,
  // FIRMS, TomTom, ...) read API keys from process.env. Its own dev server
  // loads them from its own directory's .env; since these plugins now run
  // inside LiferOS's Vite instance instead, that .env has to be loaded here
  // too, or a key added later via core/gods-eye-view/.env would silently
  // never reach the proxies.
  const gevEnv = loadEnv(mode, gevRoot, '');
  for (const [key, value] of Object.entries(gevEnv)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
  // Those keys are Odin's alone: background services (The Business, whose agents can read their environment, and
  // Automation) start without them (background.mjs). Names only, read from Odin's .env files themselves.
  process.env.LIFEROS_ODIN_ENV_NAMES = envFileNames(gevRoot, mode).join(',');

  const server = serverPlugins();
  return {
    plugins: [server.guard, react(), tailwindcss(), cesium(), gevShellPlugin(), gevContainerUnitsPlugin(), ...server.parts, releaseRestartedServersPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src')
      }
    },
    optimizeDeps: {
      entries: ['index.html', 'companion.html', 'world.html'],
      // Odin's voice on this computer (src/lib/odin/speechWorker.ts): served as they are and loaded only when that voice
      // is used. Discovered at first use instead, they made Vite reload every open LiferOS page.
      exclude: ['@huggingface/transformers', 'kokoro-js']
    },
    // Workers as modules, so the speech worker's model runtime can load its parts in a production build.
    worker: {
      format: 'es'
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          // LiferCompanion's own LiferOS (src/companionMain.tsx), opened by the phone with the computer off.
          companion: path.resolve(__dirname, 'companion.html'),
          // A world published from Worlds (src/worldSiteMain.tsx), read at <website>/w/<address>.
          world: path.resolve(__dirname, 'world.html')
        }
      }
    },
    server: {
      // One fixed address: the browser keeps LiferOS's data on this computer (mailboxes, keys, the CRM
      // when it isn't online) per address, so a dev server that drifted to another port when this one
      // was busy looked like a LiferOS with nothing in it. Busy now means it says so instead.
      port: 5175,
      strictPort: true,
      host: true,
      watch: {
        // core/gods-eye-view is imported directly (godsEyeEngine.js) and is
        // meant to be edited from here, so it's watched normally; the other
        // core/ forks are separate full apps with their own dev servers.
        // core/paperclip runs as its own server; its board is prebuilt into
        // ui/dist-liferos by vite-plugins/paperclip.mjs, not served from here.
        // .gev-cache is GEV's own provider proxies (celestrak, opensky,
        // terrain, firms, ...) writing live data to disk every few seconds
        // while the wing is open — without this ignore, every one of those
        // writes was triggering a full page reload (tearing down and
        // rebuilding the whole Cesium scene each time), which is what looked
        // like both "keeps reloading" and "runs slowly": the second one was
        // downstream of the first. apps/ holds the Relay Android app, whose
        // Gradle builds write thousands of files. Markdown (CLAUDE.md and the
        // other docs) is never part of the app, but Tailwind scans it for
        // class names, so each edit reloaded every open LiferOS page and lost
        // whatever was being written. release/ and dist-desktop/ hold builds
        // whose writes shouldn't trigger dev reloads.
        ignored: ['**/apps/**', '**/core/activepieces/**', '**/core/paperclip/**', '**/skills/**', '**/dist/**', '**/dist-desktop/**', '**/release/**', '**/.git/**', '**/.gev-cache/**', '**/tests/.out/**', '**/*.md']
      }
    }
  };
});
