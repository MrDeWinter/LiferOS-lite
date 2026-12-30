import { CanvasElement, CanvasElementType, ElementAnimation, ShapeKind, Slide, SlideData, SlideLayout, SlideTheme } from '../types';

let counter = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now()}-${counter++}`;

const textEl = (text: string, box: Pick<CanvasElement, 'x' | 'y' | 'w' | 'h'>, extra?: Partial<CanvasElement>): CanvasElement => ({
  id: nextId('el'),
  type: 'text',
  text,
  ...box,
  ...extra
});

/** Starter placeholder text boxes per layout — a real starting point, not an empty
    canvas. Every box is a normal freeform element afterward: movable, resizable,
    deletable, restylable — the layout only decides the initial arrangement. */
export function createSlide(layout: SlideLayout): Slide {
  const elementsByLayout: Record<SlideLayout, CanvasElement[]> = {
    title: [
      textEl('Click to add title', { x: 10, y: 38, w: 80, h: 16 }, { align: 'center', fontSize: 44 }),
      textEl('Click to add subtitle', { x: 20, y: 56, w: 60, h: 10 }, { align: 'center', fontSize: 20 })
    ],
    'title-content': [
      textEl('Click to add title', { x: 6, y: 8, w: 88, h: 14 }, { fontSize: 32, bold: true }),
      textEl('Click to add text', { x: 6, y: 26, w: 88, h: 62 }, { fontSize: 18 })
    ],
    'two-content': [
      textEl('Click to add title', { x: 6, y: 8, w: 88, h: 14 }, { fontSize: 32, bold: true }),
      textEl('Click to add text', { x: 6, y: 26, w: 42, h: 62 }, { fontSize: 16 }),
      textEl('Click to add text', { x: 52, y: 26, w: 42, h: 62 }, { fontSize: 16 })
    ],
    section: [
      textEl('Section title', { x: 10, y: 42, w: 80, h: 16 }, { align: 'center', fontSize: 38, bold: true })
    ],
    blank: []
  };

  return {
    id: nextId('slide'),
    elements: elementsByLayout[layout]
  };
}

const DEFAULT_BOX_BY_TYPE: Record<CanvasElementType, Pick<CanvasElement, 'x' | 'y' | 'w' | 'h'>> = {
  text: { x: 30, y: 42, w: 40, h: 16 },
  image: { x: 25, y: 25, w: 50, h: 50 },
  shape: { x: 32, y: 32, w: 36, h: 36 },
  sticker: { x: 38, y: 32, w: 24, h: 24 },
  embed: { x: 15, y: 20, w: 70, h: 60 },
  code: { x: 15, y: 20, w: 70, h: 55 },
  drawing: { x: 0, y: 0, w: 100, h: 100 }
};

const DEFAULT_STROKE_WIDTH_BY_SHAPE: Partial<Record<ShapeKind, number>> = {
  line: 3,
  arrow: 3
};

/** Creates a new freeform element for the toolbar's Insert actions, centered on an
    optional click point (slide-percentage coordinates) instead of always the same spot. */
export function createElement(type: CanvasElementType, opts?: { at?: { x: number; y: number }; shapeKind?: ShapeKind; stickerEmoji?: string; theme?: SlideTheme }): CanvasElement {
  const base = DEFAULT_BOX_BY_TYPE[type];
  const box = opts?.at
    ? {
        x: Math.max(0, Math.min(100 - base.w, opts.at.x - base.w / 2)),
        y: Math.max(0, Math.min(100 - base.h, opts.at.y - base.h / 2)),
        w: base.w,
        h: base.h
      }
    : base;
  const accent = THEME_PRESETS[opts?.theme ?? 'obsidian'].accent;

  switch (type) {
    case 'text':
      return { id: nextId('el'), type, text: 'New text box', fontSize: 18, ...box };
    case 'image':
      return { id: nextId('el'), type, src: undefined, ...box };
    case 'shape': {
      const shapeKind = opts?.shapeKind ?? 'rectangle';
      return { id: nextId('el'), type, shapeKind, fill: accent, stroke: undefined, strokeWidth: DEFAULT_STROKE_WIDTH_BY_SHAPE[shapeKind] ?? 2, ...box };
    }
    case 'sticker':
      return { id: nextId('el'), type, stickerEmoji: opts?.stickerEmoji ?? '⭐', ...box };
    case 'embed':
      return { id: nextId('el'), type, html: '', ...box };
    case 'code':
      return { id: nextId('el'), type, code: '// Your code here', codeLanguage: 'text', ...box };
    case 'drawing':
      return { id: nextId('el'), type, points: [], stroke: accent, strokeWidth: 2.5, ...box };
  }
}

export const LAYOUT_LABELS: Record<SlideLayout, string> = {
  title: 'Title Slide',
  'title-content': 'Title + Content',
  'two-content': 'Two Content',
  section: 'Section Header',
  blank: 'Blank'
};

export const SLIDE_LAYOUTS: SlideLayout[] = ['title', 'title-content', 'two-content', 'section', 'blank'];

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  diamond: 'Diamond',
  pentagon: 'Pentagon',
  hexagon: 'Hexagon',
  star: 'Star',
  heart: 'Heart',
  line: 'Line',
  arrow: 'Arrow'
};

export const SHAPE_KINDS: ShapeKind[] = ['rectangle', 'ellipse', 'triangle', 'diamond', 'pentagon', 'hexagon', 'star', 'heart', 'line', 'arrow'];

/** Regular n-gon vertices in a 0-100 viewBox, as an SVG `points` string. */
export function regularPolygonPoints(sides: number): string {
  const cx = 50;
  const cy = 50;
  const r = 46;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (-90 + (360 / sides) * i) * (Math.PI / 180);
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(' ');
}

export function starPoints(spikes = 5, outerR = 47, innerR = 19): string {
  const cx = 50;
  const cy = 50;
  const pts: string[] = [];
  const step = Math.PI / spikes;
  let angle = -Math.PI / 2;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
    angle += step;
  }
  return pts.join(' ');
}

export const HEART_PATH = 'M50,90 C22,68 3,47 3,27 C3,12 15,3 29,3 C39,3 47,9 50,19 C53,9 61,3 71,3 C85,3 97,12 97,27 C97,47 78,68 50,90 Z';

export const STICKER_EMOJIS: string[] = ['❤️', '💀', '⭐', '🔥', '✨', '⚡', '👍', '😀', '⚠️', '🎉', '💯', '🌟', '🚀', '💡', '🎯', '🏆'];

export const ANIMATION_LABELS: Record<ElementAnimation, string> = {
  none: 'No animation',
  fade: 'Fade in',
  'slide-up': 'Slide up',
  'slide-left': 'Slide in from right',
  zoom: 'Zoom in'
};

export const ANIMATION_TYPES: ElementAnimation[] = ['none', 'fade', 'slide-up', 'slide-left', 'zoom'];

export interface ThemePreset {
  label: string;
  background: string;
  titleColor: string;
  bodyColor: string;
  accent: string;
}

export const THEME_PRESETS: Record<SlideTheme, ThemePreset> = {
  obsidian: {
    label: 'Obsidian',
    background: 'linear-gradient(135deg, #12141c 0%, #1a1d2b 100%)',
    titleColor: '#f8fafc',
    bodyColor: '#c4c9c1',
    accent: '#95e8a5'
  },
  daylight: {
    label: 'Daylight',
    background: '#ffffff',
    titleColor: '#0f172a',
    bodyColor: '#475569',
    accent: '#4f46e5'
  },
  sunset: {
    label: 'Sunset',
    background: 'linear-gradient(135deg, #451a03 0%, #7c2d12 60%, #9a3412 100%)',
    titleColor: '#fff7ed',
    bodyColor: '#fed7aa',
    accent: '#fb923c'
  },
  forest: {
    label: 'Forest',
    background: 'linear-gradient(135deg, #052e16 0%, #14532d 100%)',
    titleColor: '#f0fdf4',
    bodyColor: '#bbf7d0',
    accent: '#4ade80'
  }
};

export function createDefaultSlideData(): SlideData {
  return {
    slides: [createSlide('title')],
    theme: 'obsidian'
  };
}
