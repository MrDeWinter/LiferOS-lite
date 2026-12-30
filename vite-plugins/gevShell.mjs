import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expandApplicationHtml } from '../core/gods-eye-view/build/application-html.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GEV_ROOT = path.resolve(__dirname, '../core/gods-eye-view');
const TEMPLATES_DIR = path.join(GEV_ROOT, 'src/ui/templates');
const VIRTUAL_ID = 'virtual:gev-shell-html';
const RESOLVED_VIRTUAL_ID = '\0' + VIRTUAL_ID;

/**
 * Exposes God's Eye View's real, upstream-tested body markup (its 9 template
 * partials, expanded exactly the way its own build already does for the
 * standalone page) as a virtual module LiferOS can import and mount natively —
 * so the actual DOM contract every GEV script queries via getElementById
 * (#cesiumContainer, #data-toggles, #loading-screen, etc.) is present and
 * correct, without hand-copying 56KB of markup into JSX and risking drift.
 */
export function gevShellPlugin() {
  return {
    name: 'gev-shell-html',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_VIRTUAL_ID;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_ID) return;
      const html = readFileSync(path.join(GEV_ROOT, 'index.html'), 'utf8');
      const expanded = expandApplicationHtml(html);
      const bodyMatch = expanded.match(/<body>([\s\S]*)<\/body>/);
      if (!bodyMatch) throw new Error('gevShellPlugin: could not find <body> in gods-eye-view/index.html');
      // Strip the standalone bootstrap script — LiferOS calls the real
      // application factories itself instead (see src/lib/godsEyeEngine.ts).
      const body = bodyMatch[1].replace(/<script[^>]*src="\/src\/main\.js"[^>]*><\/script>\s*/, '');
      return `export default ${JSON.stringify(body)};`;
    },
    configureServer(server) {
      server.watcher.add(TEMPLATES_DIR);
      server.watcher.add(path.join(GEV_ROOT, 'index.html'));
      server.watcher.on('change', (file) => {
        if (file.startsWith(TEMPLATES_DIR) || file === path.join(GEV_ROOT, 'index.html')) {
          const mod = server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_ID);
          if (mod) server.moduleGraph.invalidateModule(mod);
          server.ws.send({ type: 'full-reload' });
        }
      });
    },
  };
}
