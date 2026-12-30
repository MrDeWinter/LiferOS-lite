import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GEV_ROOT = path
  .resolve(__dirname, '../core/gods-eye-view')
  .split(path.sep)
  .join('/')
  .toLowerCase();

// 100vh / 50vw / 100dvh / 10vmin ... -> 100cqh / 50cqw / 100cqh / 10cqmin
const VIEWPORT_UNIT = /(\d*\.?\d+)[dsl]?v(h|w|min|max)\b/g;

/**
 * God's Eye View's stylesheets size and place its HUD against the browser
 * window (`100vh`, `26vh`, `calc(100vw - 32px)` ...), which is right when it
 * owns the whole page. Embedded in LiferOS it lives inside a panel instead,
 * so those values overshoot the panel and push the side panels down into the
 * bottom toolbar.
 *
 * This rewrites viewport units in GEV's CSS (and only GEV's) to container
 * query units, which resolve against `.gev-native-wrapper`
 * (`container-type: size`, set in GodsEyeViewport.tsx). In fullscreen the
 * wrapper fills the screen, so the result is identical to the original there.
 *
 * Runs after Vite's own CSS plugin has inlined GEV's @imports, so the one
 * `style.css` entry covers every partial.
 */
export function gevContainerUnitsPlugin() {
  return {
    name: 'gev-container-units',
    transform(code, id) {
      const file = id.split('?')[0].split(path.sep).join('/').toLowerCase();
      if (!file.endsWith('.css') || !file.startsWith(GEV_ROOT)) return null;
      if (!VIEWPORT_UNIT.test(code)) return null;
      VIEWPORT_UNIT.lastIndex = 0;
      return { code: code.replace(VIEWPORT_UNIT, '$1cq$2'), map: null };
    },
  };
}
