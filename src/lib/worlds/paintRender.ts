import { aroundOf, CELL, contourSegments, hash2, LAKE, lineKindOf, OWN, SEA_LEVEL, seeded, shadeAt, smoothLine, TERRAINS, valueNoise, type AroundDef, type PaintLine, type Roughness, type TerrainSymbol } from './paint';

/**
 * Renders a painted map (paint.ts) as a picture, in the browser: what surrounds the land with its own ground and coast
 * (shallows along water, a glow along lava, cliffs dropping into the void), the coast roughened as the author chose
 * and inked, each terrain's colour, lakes, relief shading and contour lines from the heights, symbols scattered over
 * every terrain the same way every time (the map's seed), and its lines (rivers widening as they run, roads, paths,
 * sea routes, walls, borders, cliffs), on a faint paper grain. LiferOS's own drawing: no other map maker's art.
 */

export interface PaintScene {
  grid: Uint8Array;
  heights: Uint8Array;
  cols: number;
  rows: number;
  lines: PaintLine[];
  seed: number;
  around: string;
  roughness: Roughness;
  relief: boolean;
  contours: boolean;
  peaks: boolean;
  ripples?: boolean;
  ownColor?: string;
  /** A planet that wraps east to west. */
  wrap?: boolean;
}

const INK = '#3b3428';

const canvasOf = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
};
const ctxOf = (c: HTMLCanvasElement) => {
  const x = c.getContext('2d');
  if (!x) throw new Error('This browser couldn’t draw the map.');
  return x;
};
export const rgb = (hex: string) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)] as const;

/** A terrain's colour in this painting (the author's own colour for "Your own colour"). */
export const terrainColor = (index: number, ownColor?: string) => (index === OWN && ownColor ? ownColor : TERRAINS[index]?.color ?? TERRAINS[1]!.color);

/** The grid as a PNG: each cell one pixel, its terrain in the red channel and its height in the green. Lossless. */
export async function gridToPng(grid: Uint8Array, heights: Uint8Array, cols: number, rows: number): Promise<Blob> {
  const c = canvasOf(cols, rows);
  const x = ctxOf(c);
  const img = x.createImageData(cols, rows);
  for (let i = 0; i < grid.length; i += 1) {
    img.data[i * 4] = grid[i]!;
    img.data[i * 4 + 1] = heights[i] ?? SEA_LEVEL;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('This browser couldn’t keep the painting.');
  return blob;
}

/** The grid and heights back from their PNG (a Stage 8 painting, without heights, gets flat ones). */
export async function pngToGrid(url: string, cols: number, rows: number): Promise<{ grid: Uint8Array; heights: Uint8Array }> {
  const img = new Image();
  img.decoding = 'async';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('The painting couldn’t be opened.'));
    img.src = url;
  });
  const c = canvasOf(cols, rows);
  const x = c.getContext('2d', { willReadFrequently: true });
  if (!x) throw new Error('This browser couldn’t open the painting.');
  x.drawImage(img, 0, 0, cols, rows);
  const data = x.getImageData(0, 0, cols, rows).data;
  const grid = new Uint8Array(cols * rows);
  const heights = new Uint8Array(cols * rows);
  let any = false;
  for (let i = 0; i < grid.length; i += 1) {
    grid[i] = Math.min(TERRAINS.length - 1, data[i * 4]!);
    heights[i] = data[i * 4 + 1]!;
    if (heights[i]) any = true;
  }
  if (!any) heights.fill(SEA_LEVEL);
  return { grid, heights };
}

/** Each cell's colour, as a small canvas (one pixel a cell). The surroundings take grassland's colour so coasts don't fringe. */
export function terrainCanvas(s: Pick<PaintScene, 'grid' | 'cols' | 'rows' | 'ownColor'>, flat = false, aroundColor?: string): HTMLCanvasElement {
  const c = canvasOf(s.cols, s.rows);
  const x = ctxOf(c);
  const img = x.createImageData(s.cols, s.rows);
  const colors = TERRAINS.map((_, i) => rgb(terrainColor(i, s.ownColor)));
  const around = aroundColor ? rgb(aroundColor) : colors[1]!;
  for (let i = 0; i < s.grid.length; i += 1) {
    const v = s.grid[i]!;
    const [r, g, b] = v === 0 ? (flat ? around : colors[1]!) : colors[v]!;
    img.data[i * 4] = r;
    img.data[i * 4 + 1] = g;
    img.data[i * 4 + 2] = b;
    img.data[i * 4 + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  return c;
}

const ROUGH: Record<Roughness, { amp: number; scale: number }> = { smooth: { amp: 0, scale: 1 }, natural: { amp: 150, scale: 5 }, jagged: { amp: 300, scale: 2.2 } };

/**
 * A shape at the picture's size from cells for which `inside` is true: scaled up, softened, cut at half, roughened by
 * noise (the same every time for the seed) and slightly feathered.
 */
function shapeMask(s: PaintScene, inside: (v: number) => boolean, width: number, height: number, roughness: Roughness): HTMLCanvasElement {
  const small = canvasOf(s.cols, s.rows);
  const sx = ctxOf(small);
  const img = sx.createImageData(s.cols, s.rows);
  for (let i = 0; i < s.grid.length; i += 1) img.data[i * 4 + 3] = inside(s.grid[i]!) ? 255 : 0;
  sx.putImageData(img, 0, 0);
  const big = canvasOf(width, height);
  const bx = big.getContext('2d', { willReadFrequently: true });
  if (!bx) throw new Error('This browser couldn’t draw the map.');
  const k = width / s.cols;
  bx.imageSmoothingEnabled = true;
  bx.imageSmoothingQuality = 'high';
  bx.filter = `blur(${Math.max(1, k * 0.9)}px)`;
  bx.drawImage(small, 0, 0, width, height);
  bx.filter = 'none';
  const data = bx.getImageData(0, 0, big.width, big.height);
  const a = data.data;
  const { amp, scale } = ROUGH[roughness];
  // Noise on a coarse grid (every 4 px), read back smoothly, so a big map stays quick.
  const step = 4;
  const nw = Math.ceil(big.width / step) + 2;
  const nh = Math.ceil(big.height / step) + 2;
  const noise = amp ? new Float32Array(nw * nh) : null;
  if (noise) {
    const feature = (scale * k) / step;
    for (let y = 0; y < nh; y += 1) for (let x = 0; x < nw; x += 1) noise[y * nw + x] = valueNoise(x, y, feature, s.seed) * 0.7 + valueNoise(x, y, feature / 3, s.seed + 5) * 0.3;
  }
  const W = big.width;
  for (let p = 0, i = 3; i < a.length; i += 4, p += 1) {
    let v = a[i]!;
    if (noise && v > 8 && v < 247) {
      const px = (p % W) / step;
      const py = Math.floor(p / W) / step;
      const x0 = Math.floor(px);
      const y0 = Math.floor(py);
      const tx = px - x0;
      const ty = py - y0;
      const n00 = noise[y0 * nw + x0]!;
      const n10 = noise[y0 * nw + x0 + 1]!;
      const n01 = noise[(y0 + 1) * nw + x0]!;
      const n11 = noise[(y0 + 1) * nw + x0 + 1]!;
      const n = n00 + (n10 - n00) * tx + (n01 - n00) * ty + (n00 - n10 - n01 + n11) * tx * ty;
      v += (n - 0.5) * amp;
    }
    const t = (v - 118) * 10;
    a[i] = t <= 0 ? 0 : t >= 255 ? 255 : t;
    a[i - 3] = 0;
    a[i - 2] = 0;
    a[i - 1] = 0;
  }
  bx.putImageData(data, 0, 0);
  return big;
}

/** A shape filled with one colour (from a mask), optionally softened. */
function tinted(mask: HTMLCanvasElement, color: string, blur = 0): HTMLCanvasElement {
  const c = canvasOf(mask.width, mask.height);
  const x = ctxOf(c);
  if (blur) x.filter = `blur(${blur}px)`;
  x.drawImage(mask, 0, 0);
  x.filter = 'none';
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

/** What surrounds the land: its ground, and its own texture. */
/**
 * What surrounds the land. On a planet that wraps it's shaded from the equator to the poles only, and every
 * mark is drawn on a strip a little wider than the picture whose overflow is folded back in at the other edge, so the
 * picture repeats east to west without a seam.
 */
function drawAround(x: CanvasRenderingContext2D, a: AroundDef, w: number, h: number, seed: number, unit: number, periodic = false) {
  if (!periodic) {
    const g = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
    g.addColorStop(0, a.light);
    g.addColorStop(1, a.deep);
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
    aroundMarks(x, a, w, h, seed, unit);
    return;
  }
  const g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, a.deep);
  g.addColorStop(0.5, a.light);
  g.addColorStop(1, a.deep);
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  const m = Math.ceil(unit * 70);
  const layer = canvasOf(w + m * 2, h);
  const lx = ctxOf(layer);
  lx.translate(m, 0);
  aroundMarks(lx, a, w, h, seed, unit);
  x.drawImage(layer, m, 0, w, h, 0, 0, w, h);
  x.drawImage(layer, 0, 0, m, h, w - m, 0, m, h);
  x.drawImage(layer, w + m, 0, m, h, 0, 0, m, h);
}

/** The marks of what surrounds the land: stars, specks, veins of lava, cracks in ice, dunes, clouds, wind on water. */
function aroundMarks(x: CanvasRenderingContext2D, a: AroundDef, w: number, h: number, seed: number, unit: number) {
  const rand = seeded(seed + 101);
  const area = (w * h) / (unit * unit * 100);
  if (a.stars) {
    for (let i = 0; i < area * 1.6; i += 1) {
      const r = rand();
      x.fillStyle = r > 0.97 ? 'rgba(255,225,190,0.95)' : r > 0.9 ? 'rgba(190,210,255,0.9)' : 'rgba(255,255,255,0.7)';
      x.beginPath();
      x.arc(rand() * w, rand() * h, unit * (r > 0.97 ? 0.45 : r > 0.85 ? 0.28 : 0.16), 0, Math.PI * 2);
      x.fill();
    }
  }
  if (a.id === 'void') {
    for (let i = 0; i < area * 0.25; i += 1) {
      x.fillStyle = `rgba(200,190,255,${0.08 + rand() * 0.12})`;
      x.beginPath();
      x.arc(rand() * w, rand() * h, unit * (0.2 + rand() * 0.3), 0, Math.PI * 2);
      x.fill();
    }
  }
  if (a.id === 'lava') {
    x.strokeStyle = 'rgba(255,214,120,0.55)';
    x.lineCap = 'round';
    for (let i = 0; i < area * 0.08; i += 1) {
      // A vein of brighter lava: a wandering line, smoothed.
      let px = rand() * w;
      let py = rand() * h;
      let dir = rand() * Math.PI * 2;
      const pts: [number, number][] = [[px, py]];
      for (let k = 0; k < 7; k += 1) {
        dir += (rand() - 0.5) * 1.2;
        px += Math.cos(dir) * unit * 8;
        py += Math.sin(dir) * unit * 8;
        pts.push([px, py]);
      }
      const smooth = smoothLine(pts, 3);
      x.lineWidth = unit * (0.3 + rand() * 0.5);
      x.beginPath();
      smooth.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
      x.stroke();
    }
  }
  if (a.id === 'ice') {
    x.strokeStyle = 'rgba(120,150,175,0.35)';
    x.lineWidth = Math.max(0.6, unit * 0.18);
    for (let i = 0; i < area * 0.12; i += 1) {
      let px = rand() * w;
      let py = rand() * h;
      x.beginPath();
      x.moveTo(px, py);
      for (let k = 0; k < 4; k += 1) {
        px += (rand() - 0.5) * unit * 18;
        py += (rand() - 0.5) * unit * 18;
        x.lineTo(px, py);
      }
      x.stroke();
    }
  }
  if (a.id === 'sand') {
    x.strokeStyle = 'rgba(150,110,60,0.3)';
    x.lineWidth = Math.max(0.6, unit * 0.22);
    for (let i = 0; i < area * 0.5; i += 1) {
      const px = rand() * w;
      const py = rand() * h;
      const r = unit * (2 + rand() * 2.5);
      x.beginPath();
      x.arc(px, py + r, r, Math.PI * 1.15, Math.PI * 1.85);
      x.stroke();
    }
  }
  if (a.id === 'clouds') {
    for (let i = 0; i < area * 0.3; i += 1) {
      x.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.35})`;
      x.beginPath();
      x.arc(rand() * w, rand() * h, unit * (2 + rand() * 4), 0, Math.PI * 2);
      x.fill();
    }
  }
  if (a.id === 'underdark') {
    for (let i = 0; i < area * 0.9; i += 1) {
      x.fillStyle = `rgba(${rand() > 0.5 ? '255,255,255' : '0,0,0'},${0.05 + rand() * 0.08})`;
      x.fillRect(rand() * w, rand() * h, unit * (0.3 + rand() * 0.8), unit * (0.3 + rand() * 0.8));
    }
  }
  if (a.id === 'toxic') {
    x.strokeStyle = 'rgba(210,255,120,0.35)';
    x.lineWidth = Math.max(0.6, unit * 0.18);
    for (let i = 0; i < area * 0.3; i += 1) {
      x.beginPath();
      x.arc(rand() * w, rand() * h, unit * (0.4 + rand() * 0.8), 0, Math.PI * 2);
      x.stroke();
    }
  }
  if (a.water && a.id !== 'toxic') {
    // A few strokes of wind on the water.
    x.strokeStyle = 'rgba(255,255,255,0.12)';
    x.lineWidth = Math.max(0.6, unit * 0.2);
    for (let i = 0; i < area * 0.15; i += 1) {
      const px = rand() * w;
      const py = rand() * h;
      x.beginPath();
      x.moveTo(px, py);
      x.quadraticCurveTo(px + unit * 2, py - unit * 0.8, px + unit * 4, py);
      x.stroke();
    }
  }
}

/** Ripple lines out from the coast: rings the shape of the coast, fainter as they go out. */
function drawRipples(x: CanvasRenderingContext2D, a: AroundDef, mask: HTMLCanvasElement, unit: number) {
  const color = a.water ? shade(a.deep, -0.15) : a.coastColor;
  const tint = tinted(mask, color);
  const lineW = Math.max(1, unit * 0.45);
  const ring = canvasOf(mask.width, mask.height);
  const rx = ctxOf(ring);
  [6, 12, 19].forEach((step, i) => {
    const d = unit * step;
    rx.clearRect(0, 0, ring.width, ring.height);
    rx.globalCompositeOperation = 'source-over';
    for (let k = 0; k < 24; k += 1) {
      const t = (k / 24) * Math.PI * 2;
      rx.drawImage(tint, Math.cos(t) * d, Math.sin(t) * d);
    }
    rx.globalCompositeOperation = 'destination-out';
    for (let k = 0; k < 24; k += 1) {
      const t = (k / 24) * Math.PI * 2;
      rx.drawImage(mask, Math.cos(t) * (d - lineW), Math.sin(t) * (d - lineW));
    }
    rx.drawImage(mask, 0, 0);
    x.globalAlpha = 0.55 - i * 0.15;
    x.drawImage(ring, 0, 0);
  });
  x.globalAlpha = 1;
}

const shade = (c: string, amount: number) => {
  const [r, g, b] = rgb(c);
  const t = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r + (t - r) * k)}${h(g + (t - g) * k)}${h(b + (t - b) * k)}`;
};

/** The coast, the way the surroundings meet the land. */
function drawCoast(x: CanvasRenderingContext2D, a: AroundDef, mask: HTMLCanvasElement, unit: number) {
  if (a.coast === 'shallows') {
    x.globalAlpha = 0.35;
    x.drawImage(tinted(mask, a.coastColor, unit * 9), 0, 0);
    x.globalAlpha = 0.7;
    x.drawImage(tinted(mask, a.coastColor, unit * 3), 0, 0);
    x.globalAlpha = 1;
  } else if (a.coast === 'glow') {
    x.globalAlpha = 0.75;
    x.drawImage(tinted(mask, a.coastColor, unit * 6), 0, 0);
    x.globalAlpha = 1;
    x.drawImage(tinted(mask, a.coastColor, unit * 1.5), 0, 0);
  } else if (a.coast === 'frost') {
    x.globalAlpha = 0.8;
    x.drawImage(tinted(mask, a.coastColor, unit * 5), 0, 0);
    x.globalAlpha = 1;
  } else if (a.coast === 'cliffs') {
    // The land seen from a little above: its rock face drops below it, with a shadow under that.
    x.globalAlpha = 0.45;
    x.drawImage(tinted(mask, '#000000', unit * 4), unit * 2, unit * 6);
    x.globalAlpha = 1;
    const face = tinted(mask, a.coastColor);
    const drop = Math.max(2, unit * 4);
    for (let d = drop; d > 0; d -= Math.max(1, unit * 0.5)) x.drawImage(face, 0, d);
  }
}

type Mark = { y: number; draw: () => void };

/** One symbol at (px, py), `unit` the size of a cell on the picture. */
function symbolAt(x: CanvasRenderingContext2D, kind: TerrainSymbol, px: number, py: number, unit: number, r: number): Mark | null {
  const ink = (w = 0.3) => {
    x.strokeStyle = INK;
    x.lineWidth = unit * w;
    x.lineCap = 'round';
    x.lineJoin = 'round';
  };
  switch (kind) {
    case 'mountains':
    case 'peaks':
    case 'volcano': {
      const big = kind === 'peaks' ? 1.5 : kind === 'volcano' ? 1.3 : 1;
      const h = unit * (2.6 + r * 1.6) * big;
      const w = h * (0.9 + r * 0.3);
      return {
        y: py,
        draw: () => {
          x.beginPath();
          x.moveTo(px - w, py);
          x.lineTo(px - w * 0.1, py - h);
          x.lineTo(px + w, py);
          x.closePath();
          x.fillStyle = kind === 'volcano' ? '#8a7268' : '#c9bfae';
          x.fill();
          x.beginPath();
          x.moveTo(px - w * 0.1, py - h);
          x.lineTo(px + w, py);
          x.lineTo(px + w * 0.15, py);
          x.closePath();
          x.fillStyle = 'rgba(70,58,44,0.35)';
          x.fill();
          if (kind === 'peaks') {
            x.beginPath();
            x.moveTo(px - w * 0.1, py - h);
            x.lineTo(px - w * 0.42, py - h * 0.62);
            x.lineTo(px - w * 0.12, py - h * 0.7);
            x.lineTo(px + w * 0.25, py - h * 0.6);
            x.closePath();
            x.fillStyle = '#ffffff';
            x.fill();
          }
          ink(0.32);
          x.beginPath();
          x.moveTo(px - w, py);
          x.lineTo(px - w * 0.1, py - h);
          x.lineTo(px + w, py);
          x.stroke();
          if (kind === 'volcano') {
            x.fillStyle = '#e2631c';
            x.beginPath();
            x.ellipse(px - w * 0.1, py - h, w * 0.18, unit * 0.35, 0, 0, Math.PI * 2);
            x.fill();
            x.strokeStyle = 'rgba(90,80,75,0.55)';
            x.lineWidth = unit * 0.5;
            x.beginPath();
            x.moveTo(px - w * 0.1, py - h);
            x.quadraticCurveTo(px + w * 0.4, py - h * 1.4, px + w * 0.1, py - h * 1.8);
            x.stroke();
          }
        },
      };
    }
    case 'hills': {
      const w = unit * (1.8 + r * 0.8);
      return {
        y: py,
        draw: () => {
          ink(0.3);
          x.beginPath();
          x.moveTo(px - w, py);
          x.quadraticCurveTo(px, py - w * 1.1, px + w, py);
          x.stroke();
        },
      };
    }
    case 'mesa': {
      const w = unit * (2 + r);
      const h = unit * (1.4 + r * 0.6);
      return {
        y: py,
        draw: () => {
          x.beginPath();
          x.moveTo(px - w, py);
          x.lineTo(px - w * 0.6, py - h);
          x.lineTo(px + w * 0.6, py - h);
          x.lineTo(px + w, py);
          x.closePath();
          x.fillStyle = '#b8754a';
          x.fill();
          ink(0.28);
          x.stroke();
        },
      };
    }
    case 'broadleaf':
    case 'jungle': {
      const s = unit * (kind === 'jungle' ? 1.3 : 1.1) * (0.85 + r * 0.4);
      return {
        y: py,
        draw: () => {
          x.fillStyle = r > 0.5 ? (kind === 'jungle' ? '#2f6a2c' : '#4a7742') : kind === 'jungle' ? '#376f31' : '#557f48';
          x.beginPath();
          x.arc(px, py - s, s, 0, Math.PI * 2);
          x.fill();
          ink(0.16);
          x.stroke();
          x.beginPath();
          x.moveTo(px, py);
          x.lineTo(px, py - s * 0.3);
          x.stroke();
        },
      };
    }
    case 'pine': {
      const h = unit * (1.6 + r * 0.8);
      return {
        y: py,
        draw: () => {
          x.beginPath();
          x.moveTo(px - h * 0.45, py);
          x.lineTo(px, py - h * 1.6);
          x.lineTo(px + h * 0.45, py);
          x.closePath();
          x.fillStyle = r > 0.5 ? '#35573a' : '#3e6241';
          x.fill();
          ink(0.16);
          x.stroke();
        },
      };
    }
    case 'deadwood': {
      const h = unit * (1.4 + r * 0.6);
      return {
        y: py,
        draw: () => {
          ink(0.2);
          x.beginPath();
          x.moveTo(px, py);
          x.lineTo(px, py - h);
          x.moveTo(px, py - h * 0.6);
          x.lineTo(px - h * 0.35, py - h * 0.95);
          x.moveTo(px, py - h * 0.45);
          x.lineTo(px + h * 0.3, py - h * 0.8);
          x.stroke();
        },
      };
    }
    case 'grass':
    case 'meadow':
    case 'steppe':
    case 'savanna':
    case 'tundra': {
      const s = unit * 0.8;
      return {
        y: py,
        draw: () => {
          x.strokeStyle = kind === 'tundra' ? 'rgba(100,110,95,0.55)' : 'rgba(70,90,45,0.5)';
          x.lineWidth = unit * 0.16;
          x.lineCap = 'round';
          x.beginPath();
          for (const d of [-0.5, 0, 0.5]) {
            x.moveTo(px + d * s, py);
            x.lineTo(px + d * s * 1.6, py - s * (1 - Math.abs(d) * 0.6));
          }
          x.stroke();
          if (kind === 'meadow' && r > 0.6) {
            x.fillStyle = r > 0.8 ? '#e9d36a' : '#f2f2f2';
            x.beginPath();
            x.arc(px + s, py - s * 0.6, unit * 0.22, 0, Math.PI * 2);
            x.fill();
          }
          if (kind === 'savanna' && r > 0.85) {
            // A lone flat-topped tree.
            x.fillStyle = '#6b7f3a';
            x.beginPath();
            x.ellipse(px + s * 2, py - s * 2.2, s * 1.6, s * 0.5, 0, 0, Math.PI * 2);
            x.fill();
            x.strokeStyle = INK;
            x.beginPath();
            x.moveTo(px + s * 2, py);
            x.lineTo(px + s * 2, py - s * 2);
            x.stroke();
          }
        },
      };
    }
    case 'fields': {
      const w = unit * 3;
      const h = unit * 2;
      return {
        y: py - 1000,
        draw: () => {
          x.save();
          x.translate(px, py);
          x.rotate((r - 0.5) * 0.6);
          x.strokeStyle = 'rgba(120,100,50,0.45)';
          x.lineWidth = unit * 0.14;
          x.strokeRect(-w / 2, -h / 2, w, h);
          x.beginPath();
          for (let k = 1; k < 4; k += 1) {
            x.moveTo(-w / 2, -h / 2 + (h * k) / 4);
            x.lineTo(w / 2, -h / 2 + (h * k) / 4);
          }
          x.stroke();
          x.restore();
        },
      };
    }
    case 'marsh':
      return {
        y: py,
        draw: () => {
          const w = unit * 1.6;
          x.strokeStyle = 'rgba(55,70,48,0.8)';
          x.lineWidth = unit * 0.22;
          x.lineCap = 'round';
          x.beginPath();
          x.moveTo(px - w, py);
          x.lineTo(px + w, py);
          for (const d of [-0.5, 0, 0.5]) {
            x.moveTo(px + d * w, py);
            x.lineTo(px + d * w * 1.2, py - unit * (0.9 + Math.abs(d)));
          }
          x.stroke();
        },
      };
    case 'desert':
    case 'beach':
    case 'ash':
      return {
        y: py,
        draw: () => {
          x.fillStyle = kind === 'ash' ? 'rgba(60,55,52,0.5)' : kind === 'beach' ? 'rgba(170,140,90,0.45)' : 'rgba(150,118,70,0.55)';
          for (let i = 0; i < 3; i += 1) {
            x.beginPath();
            x.arc(px + (i - 1) * unit * 0.9, py + (i % 2) * unit * 0.4, unit * 0.2, 0, Math.PI * 2);
            x.fill();
          }
        },
      };
    case 'dunes':
      return {
        y: py,
        draw: () => {
          const r2 = unit * (1.6 + r);
          x.strokeStyle = 'rgba(150,110,60,0.6)';
          x.lineWidth = unit * 0.22;
          x.beginPath();
          x.arc(px, py + r2, r2, Math.PI * 1.15, Math.PI * 1.85);
          x.stroke();
        },
      };
    case 'rocks':
      return {
        y: py,
        draw: () => {
          const s = unit * (0.6 + r * 0.6);
          x.fillStyle = '#8a8274';
          x.beginPath();
          x.moveTo(px - s, py);
          x.lineTo(px - s * 0.4, py - s);
          x.lineTo(px + s * 0.6, py - s * 0.8);
          x.lineTo(px + s, py);
          x.closePath();
          x.fill();
          ink(0.16);
          x.stroke();
        },
      };
    case 'snow':
      return {
        y: py,
        draw: () => {
          x.strokeStyle = 'rgba(140,160,175,0.6)';
          x.lineWidth = unit * 0.2;
          x.beginPath();
          x.moveTo(px - unit, py);
          x.lineTo(px + unit, py - unit * 0.3);
          x.stroke();
        },
      };
    case 'crystal': {
      const h = unit * (1.4 + r);
      return {
        y: py,
        draw: () => {
          x.beginPath();
          x.moveTo(px, py - h);
          x.lineTo(px + h * 0.35, py - h * 0.4);
          x.lineTo(px, py);
          x.lineTo(px - h * 0.35, py - h * 0.4);
          x.closePath();
          x.fillStyle = r > 0.5 ? '#c7e3f0' : '#d9c7f0';
          x.fill();
          ink(0.16);
          x.stroke();
        },
      };
    }
    default:
      return null;
  }
}

/** How far apart a terrain's symbols are, in cells. */
const SPACING: Partial<Record<TerrainSymbol, number>> = {
  mountains: 5, peaks: 6, volcano: 9, hills: 5, mesa: 6, broadleaf: 3, jungle: 2.4, pine: 2.6, deadwood: 4, grass: 7, meadow: 5, steppe: 8, savanna: 6, tundra: 7, fields: 7, marsh: 5, desert: 4, beach: 4, ash: 4, dunes: 5, rocks: 4, snow: 7, crystal: 5,
};

function drawSymbols(x: CanvasRenderingContext2D, s: PaintScene, k: number, unit: number) {
  const rand = seeded(s.seed);
  const at = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= s.cols || cy >= s.rows ? 0 : s.grid[cy * s.cols + cx]!);
  const inland = (cx: number, cy: number, r: number) => {
    for (let dy = -r; dy <= r; dy += 1) for (let dx = -r; dx <= r; dx += 1) if (!at(cx + dx, cy + dy) || at(cx + dx, cy + dy) === LAKE) return false;
    return true;
  };
  const marks: Mark[] = [];
  const kinds = new Map<number, TerrainSymbol>();
  TERRAINS.forEach((t, i) => kinds.set(i, t.symbol));
  // One pass per spacing, so each terrain's symbols sit on their own lattice, jittered.
  const used = new Set<number>();
  for (let i = 0; i < s.grid.length; i += 1) used.add(s.grid[i]!);
  for (const t of used) {
    const kind = kinds.get(t) ?? 'none';
    const step = SPACING[kind];
    if (!step) continue;
    for (let cy = 0; cy < s.rows; cy += step) {
      const row = Math.round(cy / step);
      for (let cx = row % 2 ? step / 2 : 0; cx < s.cols; cx += step) {
        const jx = Math.round(cx + (hash2(cx * 7, cy, s.seed + t) - 0.5) * step * 0.8);
        const jy = Math.round(cy + (hash2(cx, cy * 5, s.seed + t * 3) - 0.5) * step * 0.8);
        if (at(jx, jy) !== t || !inland(jx, jy, 1)) continue;
        const mark = symbolAt(x, kind, (jx + 0.5) * k, (jy + 0.5) * k, unit, rand());
        if (mark) marks.push(mark);
      }
    }
  }
  // Mountains where the land is high, whatever is painted there.
  if (s.peaks) {
    for (let cy = 0; cy < s.rows; cy += 5) {
      for (let cx = (cy / 5) % 2 ? 2 : 0; cx < s.cols; cx += 5) {
        const jx = Math.round(cx + (hash2(cx, cy, s.seed + 404) - 0.5) * 4);
        const jy = Math.round(cy + (hash2(cy, cx, s.seed + 405) - 0.5) * 4);
        if (jx < 0 || jy < 0 || jx >= s.cols || jy >= s.rows || !inland(jx, jy, 1)) continue;
        const h = s.heights[jy * s.cols + jx]!;
        const own = kinds.get(at(jx, jy));
        if (h < 165 || own === 'mountains' || own === 'peaks' || own === 'volcano') continue;
        const mark = symbolAt(x, h > 215 ? 'peaks' : 'mountains', (jx + 0.5) * k, (jy + 0.5) * k, unit, rand());
        if (mark) marks.push(mark);
      }
    }
  }
  marks.sort((a, b) => a.y - b.y);
  for (const m of marks) m.draw();
}

const DASHES: Record<string, (u: number) => number[]> = {
  solid: () => [],
  dashed: (u) => [u * 2.2, u * 1.4],
  dotted: (u) => [u * 0.2, u * 1.1],
  dashdot: (u) => [u * 2.4, u * 1, u * 0.3, u * 1],
};

/** The lines (rivers first, then the rest), each in its kind's way unless it has its own colour and dash. */
export function drawLines(x: CanvasRenderingContext2D, lines: PaintLine[], scale: number, unit: number) {
  const order = ['river', 'cliff', 'border', 'searoute', 'path', 'road', 'wall'];
  for (const l of [...lines].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
    const kind = lineKindOf(l.kind);
    const color = l.color ?? kind.color;
    const dash = DASHES[l.dash ?? kind.dash]!(unit);
    const pts = smoothLine(l.points.map(([a, b]) => [a * scale, b * scale] as [number, number]), 3);
    if (pts.length < 2) continue;
    const width = Math.max(1, l.width * scale);
    const path = () => {
      x.beginPath();
      x.moveTo(pts[0]![0], pts[0]![1]);
      for (const p of pts.slice(1)) x.lineTo(p[0], p[1]);
    };
    x.lineCap = l.dash === 'dotted' || (!l.dash && kind.dash === 'dotted') ? 'round' : 'round';
    x.lineJoin = 'round';
    if (l.kind === 'river' && !l.dash) {
      // Thin at its source, widening to its full width by the end.
      x.strokeStyle = color;
      x.setLineDash([]);
      for (let i = 1; i < pts.length; i += 1) {
        x.beginPath();
        x.moveTo(pts[i - 1]![0], pts[i - 1]![1]);
        x.lineTo(pts[i]![0], pts[i]![1]);
        x.lineWidth = width * (0.3 + 0.7 * (i / (pts.length - 1)));
        x.stroke();
      }
      continue;
    }
    if (l.kind === 'road' || l.kind === 'path') {
      path();
      x.setLineDash([]);
      x.strokeStyle = 'rgba(250,240,220,0.6)';
      x.lineWidth = width + unit * 0.5;
      x.stroke();
    }
    if (l.kind === 'wall') {
      path();
      x.setLineDash([]);
      x.strokeStyle = 'rgba(0,0,0,0.25)';
      x.lineWidth = width + unit * 0.6;
      x.stroke();
    }
    path();
    x.setLineDash(dash);
    x.strokeStyle = color;
    x.lineWidth = width;
    x.stroke();
    x.setLineDash([]);
    if (l.kind === 'wall' || l.kind === 'cliff') {
      // Towers along a wall; hachures down a cliff's face.
      let walked = 0;
      const every = l.kind === 'wall' ? unit * 7 : unit * 1.4;
      for (let i = 1; i < pts.length; i += 1) {
        const [ax, ay] = pts[i - 1]!;
        const [bx, by] = pts[i]!;
        const seg = Math.hypot(bx - ax, by - ay);
        while (walked <= seg) {
          const t = seg ? walked / seg : 0;
          const px = ax + (bx - ax) * t;
          const py = ay + (by - ay) * t;
          if (l.kind === 'wall') {
            x.fillStyle = color;
            x.fillRect(px - width * 0.9, py - width * 0.9, width * 1.8, width * 1.8);
          } else {
            const nx = -(by - ay) / (seg || 1);
            const ny = (bx - ax) / (seg || 1);
            x.strokeStyle = color;
            x.lineWidth = Math.max(0.6, width * 0.4);
            x.beginPath();
            x.moveTo(px, py);
            x.lineTo(px + nx * unit * 1.6, py + ny * unit * 1.6);
            x.stroke();
          }
          walked += every;
        }
        walked -= seg;
      }
    }
  }
}

function grain(x: CanvasRenderingContext2D, w: number, h: number, seed: number, dark: boolean, periodic = false) {
  // On a planet the tile's width divides the picture's, so the grain meets itself at the seam.
  let size = 160;
  if (periodic) for (let d = 120; d <= 220; d += 1) if (w % d === 0) {
    size = d;
    break;
  }
  const tile = canvasOf(size, 160);
  const t = ctxOf(tile);
  const img = t.createImageData(size, 160);
  const rand = seeded(seed + 7);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 120 + rand() * 135;
    img.data[i] = v;
    img.data[i + 1] = v * 0.97;
    img.data[i + 2] = v * 0.9;
    img.data[i + 3] = dark ? 10 : 26;
  }
  t.putImageData(img, 0, 0);
  const pattern = x.createPattern(tile, 'repeat');
  if (pattern) {
    x.globalCompositeOperation = 'multiply';
    x.fillStyle = pattern;
    x.fillRect(0, 0, w, h);
    x.globalCompositeOperation = 'source-over';
  }
  // Darker towards the edges; on a planet only towards the poles.
  const edge = dark ? 'rgba(0,0,0,0.3)' : 'rgba(60,40,20,0.22)';
  let v: CanvasGradient;
  if (periodic) {
    v = x.createLinearGradient(0, 0, 0, h);
    v.addColorStop(0, edge);
    v.addColorStop(0.25, 'rgba(60,40,20,0)');
    v.addColorStop(0.75, 'rgba(60,40,20,0)');
    v.addColorStop(1, edge);
  } else {
    v = x.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    v.addColorStop(0, 'rgba(60,40,20,0)');
    v.addColorStop(1, edge);
  }
  x.fillStyle = v;
  x.fillRect(0, 0, w, h);
}

/** Relief shading: shadows where the land slopes away from the light, one pixel a cell. */
function reliefCanvas(s: PaintScene): HTMLCanvasElement | null {
  let lo = 255;
  let hi = 0;
  for (let i = 0; i < s.heights.length; i += 1) {
    if (!s.grid[i]) continue;
    lo = Math.min(lo, s.heights[i]!);
    hi = Math.max(hi, s.heights[i]!);
  }
  if (hi - lo < 4) return null;
  const c = canvasOf(s.cols, s.rows);
  const x = ctxOf(c);
  const img = x.createImageData(s.cols, s.rows);
  for (let y = 0; y < s.rows; y += 1) {
    for (let cx = 0; cx < s.cols; cx += 1) {
      const i = y * s.cols + cx;
      const shade = shadeAt(s.heights, s.cols, s.rows, cx, y);
      const high = Math.max(0, (s.heights[i]! - SEA_LEVEL) / 215);
      // Shadows dark; high ground a little paler.
      if (shade < 0.97) {
        img.data[i * 4 + 3] = Math.round((1 - shade) * 170);
      } else if (high > 0.35) {
        img.data[i * 4] = 255;
        img.data[i * 4 + 1] = 250;
        img.data[i * 4 + 2] = 235;
        img.data[i * 4 + 3] = Math.round((high - 0.35) * 90);
      }
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}

/**
 * The painted map as a picture `scale` times the map's own size (1 for the saved picture, less for a preview). The
 * map's own size is the grid's cells times CELL pixels.
 */
export function renderPainted(s: PaintScene, scale = 1): HTMLCanvasElement {
  if (!s.wrap) return renderFlat(s, scale);
  // What surrounds the land, drawn once a whole picture wide so it repeats without a seam.
  const across = Math.round(s.cols * CELL * scale);
  const tall = Math.round(s.rows * CELL * scale);
  const unit = Math.max(0.6, CELL * scale);
  const around = aroundOf(s.around);
  const tile = canvasOf(across, tall);
  drawAround(ctxOf(tile), around, across, tall, s.seed, unit, true);
  // A planet: drawn with a strip of the other side added at each edge, then cut back, so coasts run on across it.
  const pad = Math.max(4, Math.ceil(s.cols / 8));
  const cols = s.cols + pad * 2;
  const grid = new Uint8Array(cols * s.rows);
  const heights = new Uint8Array(cols * s.rows);
  for (let y = 0; y < s.rows; y += 1)
    for (let x = 0; x < cols; x += 1) {
      const sx = (((x - pad) % s.cols) + s.cols) % s.cols;
      grid[y * cols + x] = s.grid[y * s.cols + sx]!;
      heights[y * cols + x] = s.heights[y * s.cols + sx]!;
    }
  const shift = (dx: number) => s.lines.map((l) => ({ ...l, points: l.points.map(([px, py]) => [px + dx, py] as [number, number]) }));
  const lines = [...shift(pad * CELL), ...shift(pad * CELL - s.cols * CELL), ...shift(pad * CELL + s.cols * CELL)];
  const padPx = Math.round(pad * CELL * scale);
  const wide = renderFlat({ ...s, wrap: false, cols, grid, heights, lines }, scale, { tile, padPx });
  const out = canvasOf(across, tall);
  const ox = ctxOf(out);
  ox.drawImage(wide, padPx, 0, out.width, out.height, 0, 0, out.width, out.height);
  // The grain last, on the cut picture, in a tile that fits its width an even number of times.
  grain(ox, out.width, out.height, s.seed, around.id === 'space' || around.id === 'void' || around.id === 'underdark', true);
  return out;
}

/** A flat painted map; on a planet its surroundings come as a tile a picture wide and the grain is left to after the cut. */
function renderFlat(s: PaintScene, scale = 1, periodic?: { tile: HTMLCanvasElement; padPx: number }): HTMLCanvasElement {
  const width = Math.round(s.cols * CELL * scale);
  const height = Math.round(s.rows * CELL * scale);
  const k = width / s.cols;
  const unit = Math.max(0.6, CELL * scale);
  const around = aroundOf(s.around);
  const out = canvasOf(width, height);
  const x = ctxOf(out);
  if (periodic) for (let ox = periodic.padPx - periodic.tile.width; ox < width; ox += periodic.tile.width) x.drawImage(periodic.tile, ox, 0);
  else drawAround(x, around, width, height, s.seed, unit);
  const mask = shapeMask(s, (v) => v !== 0, width, height, s.roughness);
  drawCoast(x, around, mask, unit);
  if (s.ripples) drawRipples(x, around, mask, unit);
  // The coast in ink: the land a little bigger, in ink, under the land.
  const inked = tinted(mask, INK);
  const r = Math.max(1, unit * 0.45);
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) x.drawImage(inked, Math.cos(a) * r, Math.sin(a) * r);
  // The land's terrain colours, softened between terrains, with relief, cut to the coast.
  const land = canvasOf(width, height);
  const lx = ctxOf(land);
  lx.imageSmoothingEnabled = true;
  lx.imageSmoothingQuality = 'high';
  lx.filter = `blur(${Math.max(1, k * 0.7)}px)`;
  lx.drawImage(terrainCanvas(s), 0, 0, width, height);
  lx.filter = 'none';
  if (s.relief) {
    const relief = reliefCanvas(s);
    if (relief) {
      lx.filter = `blur(${Math.max(0.5, k * 0.5)}px)`;
      lx.drawImage(relief, 0, 0, width, height);
      lx.filter = 'none';
    }
  }
  lx.globalCompositeOperation = 'destination-in';
  lx.drawImage(mask, 0, 0);
  x.drawImage(land, 0, 0);
  // Lakes: water inside the land, with their own shallows and ink.
  let lakes = false;
  for (let i = 0; i < s.grid.length && !lakes; i += 1) if (s.grid[i] === LAKE) lakes = true;
  if (lakes) {
    const lakeMask = shapeMask(s, (v) => v === LAKE, width, height, 'smooth');
    const lakeInk = tinted(lakeMask, INK);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 4) x.drawImage(lakeInk, Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
    x.drawImage(tinted(lakeMask, '#5d8aab'), 0, 0);
    const inner = canvasOf(width, height);
    const ix = ctxOf(inner);
    ix.drawImage(tinted(lakeMask, '#a9cfe0'), 0, 0);
    ix.globalCompositeOperation = 'destination-out';
    ix.filter = `blur(${unit * 2}px)`;
    ix.drawImage(lakeMask, 0, 0);
    ix.filter = 'none';
    x.globalAlpha = 0.6;
    x.drawImage(inner, 0, 0);
    x.globalAlpha = 1;
  }
  if (s.contours) {
    const landCells = new Uint8Array(s.grid.length);
    for (let i = 0; i < s.grid.length; i += 1) landCells[i] = s.grid[i] && s.grid[i] !== LAKE ? 1 : 0;
    x.strokeStyle = 'rgba(92,66,40,0.45)';
    x.lineCap = 'round';
    let n = 0;
    for (let level = SEA_LEVEL + 18; level < 255; level += 18, n += 1) {
      const segs = contourSegments(s.heights, s.cols, s.rows, level, landCells);
      if (!segs.length) continue;
      x.lineWidth = Math.max(0.5, unit * (n % 4 === 3 ? 0.28 : 0.14));
      x.beginPath();
      for (const [ax, ay, bx, by] of segs) {
        x.moveTo((ax + 0.5) * k, (ay + 0.5) * k);
        x.lineTo((bx + 0.5) * k, (by + 0.5) * k);
      }
      x.stroke();
    }
  }
  drawSymbols(x, s, k, unit);
  drawLines(x, s.lines, scale, unit);
  if (!periodic) grain(x, width, height, s.seed, around.id === 'space' || around.id === 'void' || around.id === 'underdark');
  return out;
}

export const canvasBlob = (c: HTMLCanvasElement, type = 'image/webp', quality = 0.9) =>
  new Promise<Blob>((resolve, reject) =>
    c.toBlob((b) => {
      if (b) return resolve(b);
      c.toBlob((p) => (p ? resolve(p) : reject(new Error('This browser couldn’t keep the picture.'))), 'image/png');
    }, type, quality),
  );
