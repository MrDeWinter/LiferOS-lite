import { FONT_BY_SLUG, FONTSHARE_FONTS, type FontshareFont, type FontGroup } from '../data/fontshareFonts';

/**
 * Loads Fontshare fonts on demand through Fontshare's CSS API
 * (api.fontshare.com/v2/css), the way Fontshare asks sites to embed them.
 * Each font is fetched once, and only when a page, a preview or a text
 * selection actually uses it.
 */
const loaded = new Set<string>();

const FALLBACK: Record<FontGroup, string> = {
  Sans: "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif",
  Serif: "Georgia, 'Times New Roman', serif",
  Display: "-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif",
  Script: "'Segoe Script', 'Brush Script MT', cursive",
  Mono: "'SF Mono', 'JetBrains Mono', ui-monospace, Consolas, monospace",
};

function cssUrl(font: FontshareFont): string {
  let spec: string;
  if (font.variable) spec = font.italic ? '1,2' : '1';
  else {
    const weights = font.weights.length ? font.weights : [400];
    spec = [...weights, ...(font.italic ? weights.map((w) => w + 1) : [])].join(',');
  }
  return `https://api.fontshare.com/v2/css?f[]=${font.slug}@${spec}&display=swap`;
}

/** The stylesheet address for a catalogue font (for documents made outside this page: a CV's file). */
export function fontCssUrl(slug: string): string | undefined {
  const font = FONT_BY_SLUG.get(slug);
  return font ? cssUrl(font) : undefined;
}

export function loadFont(slug: string | undefined | null): void {
  if (!slug || loaded.has(slug) || typeof document === 'undefined') return;
  const font = FONT_BY_SLUG.get(slug);
  if (!font) return;
  loaded.add(slug);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = cssUrl(font);
  link.dataset.fontshare = slug;
  document.head.appendChild(link);
}

/** A CSS font-family value: the font, then a close system fallback. */
export function fontStack(slug: string | undefined | null): string | undefined {
  const font = slug ? FONT_BY_SLUG.get(slug) : undefined;
  return font ? `'${font.name}', ${FALLBACK[font.group]}` : undefined;
}

/** Load every Fontshare font named in a document's HTML (fonts set on selected text). */
export function loadFontsInHtml(html: string | undefined): void {
  if (!html || !html.includes('font-family')) return;
  for (const font of FONTSHARE_FONTS) {
    if (html.includes(font.name)) loadFont(font.slug);
  }
}

/** Which catalogue font a CSS font-family value starts with, if any. */
export function fontFromFamily(family: string | undefined | null): FontshareFont | undefined {
  if (!family) return undefined;
  const first = family.split(',')[0].trim().replace(/^['"]|['"]$/g, '');
  return FONTSHARE_FONTS.find((f) => f.name === first);
}
