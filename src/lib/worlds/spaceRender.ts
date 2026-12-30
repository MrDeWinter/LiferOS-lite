import { seeded } from './cityGeom';
import { layoutSystem, sampleGalaxy, starKindOf, universeGalaxies, type Sky } from './space';

/**
 * Drawing a space map's sky on a canvas, in the browser: the dark with its star field, a galaxy (its haze
 * and its stars, drawn from the same sampler the star systems are scattered with), nebulae as soft clouds, and for a
 * star system its star's glow, its orbits and its belts. The bodies and star systems themselves are the map's pins.
 */

function rgb(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1]!, 16) : 0xffffff;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const mix = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: [number, number, number], a: number) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;

/** Draws a sky onto a canvas `w` by `h` (the picture's size times `scale`). */
export function drawSky(ctx: CanvasRenderingContext2D, sky: Sky, W: number, H: number, scale: number): void {
  const w = W * scale;
  const h = H * scale;
  ctx.save();
  // The dark, a little lighter in the middle.
  const bg = rgb(sky.background);
  const g0 = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.hypot(w, h) / 2);
  g0.addColorStop(0, css(mix(bg, [40, 46, 80], 0.35), 1));
  g0.addColorStop(1, css(bg, 1));
  ctx.fillStyle = g0;
  ctx.fillRect(0, 0, w, h);

  // Background stars.
  const rnd = seeded(sky.seed * 3 + 1);
  const count = Math.round(sky.stars * ((W * H) / 1600));
  const tints: [number, number, number][] = [[255, 255, 255], [200, 215, 255], [255, 236, 200], [255, 205, 170]];
  for (let i = 0; i < count; i += 1) {
    const x = rnd() * w;
    const y = rnd() * h;
    const b = rnd() ** 3;
    const r = (0.35 + b * 1.4) * Math.max(0.6, scale * 1.4);
    ctx.fillStyle = css(tints[Math.floor(rnd() * tints.length)]!, 0.35 + b * 0.65);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    if (b > 0.75) {
      ctx.strokeStyle = css([230, 240, 255], 0.35);
      ctx.lineWidth = Math.max(0.4, r * 0.35);
      ctx.beginPath();
      ctx.moveTo(x - r * 4, y);
      ctx.lineTo(x + r * 4, y);
      ctx.moveTo(x, y - r * 4);
      ctx.lineTo(x, y + r * 4);
      ctx.stroke();
    }
  }

  ctx.globalCompositeOperation = 'lighter';
  // A galaxy: its haze drawn small and stretched up (soft), then its stars sharp.
  if (sky.kind === 'galaxy' && sky.galaxy && sky.galaxy.shape !== 'none') {
    const g = sky.galaxy;
    const core = rgb(g.core);
    const arm = rgb(g.armColor);
    // The haze: the galaxy's light gathered pixel by pixel on a small grid, its brightness set from how bright the
    // brightest part gets (so a compact galaxy doesn't burn out to white), then softened as it's drawn up.
    const hazeK = 0.25;
    const hw = Math.max(1, Math.round(w * hazeK));
    const hh = Math.max(1, Math.round(h * hazeK));
    const acc = new Float32Array(hw * hh * 3);
    const prnd = seeded(sky.seed * 7 + 2);
    const n = Math.round(60_000 * g.glow);
    for (let i = 0; i < n; i += 1) {
      const p = sampleGalaxy(g, W, H, sky.seed, prnd);
      const x = Math.floor(p.x * scale * hazeK);
      const y = Math.floor(p.y * scale * hazeK);
      if (x < 0 || y < 0 || x >= hw || y >= hh) continue;
      const c = mix(core, arm, Math.min(1, p.where * 1.6));
      const k = (y * hw + x) * 3;
      acc[k] += c[0];
      acc[k + 1] += c[1];
      acc[k + 2] += c[2];
    }
    // How bright: the 99th brightest in a hundred lit pixels sits near the top.
    const lit: number[] = [];
    for (let i = 0; i < hw * hh; i += 1) if (acc[i * 3]! + acc[i * 3 + 1]! + acc[i * 3 + 2]! > 0) lit.push(acc[i * 3]! + acc[i * 3 + 1]! + acc[i * 3 + 2]!);
    lit.sort((x, y) => x - y);
    const top = lit.length ? lit[Math.floor(lit.length * 0.99)]! / 3 : 1;
    const exposure = 2.2 / Math.max(1, top);
    const haze = document.createElement('canvas');
    haze.width = hw;
    haze.height = hh;
    const hx = haze.getContext('2d')!;
    const img = hx.createImageData(hw, hh);
    for (let i = 0; i < hw * hh; i += 1) {
      for (let c = 0; c < 3; c += 1) img.data[i * 4 + c] = Math.round(255 * (1 - Math.exp(-(acc[i * 3 + c]! / 255) * exposure * 255 * Math.min(1.4, g.glow))));
      img.data[i * 4 + 3] = 255;
    }
    hx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = `blur(${Math.max(1, Math.round(10 * scale))}px)`;
    ctx.drawImage(haze, 0, 0, w, h);
    ctx.filter = `blur(${Math.max(1, Math.round(3 * scale))}px)`;
    ctx.globalAlpha = 0.6;
    ctx.drawImage(haze, 0, 0, w, h);
    ctx.globalAlpha = 1;
    ctx.filter = 'none';
    const sharp = Math.round(14_000 * g.glow);
    for (let i = 0; i < sharp; i += 1) {
      const p = sampleGalaxy(g, W, H, sky.seed, prnd);
      const c = mix(core, arm, Math.min(1, p.where * 1.5));
      ctx.fillStyle = css(mix(c, [255, 255, 255], 0.4), 0.15 + prnd() * 0.4);
      const s = Math.max(0.5, (0.5 + prnd() * 1.3) * scale * 1.2);
      ctx.fillRect(p.x * scale - s / 2, p.y * scale - s / 2, s, s);
    }
    // The cores' glow.
    const cores = g.shape === 'galaxies' ? universeGalaxies(g, W, H, sky.seed).map((u) => ({ x: u.x, y: u.y, r: u.r * 0.35 })) : [{ x: W / 2, y: H / 2, r: (Math.min(W, H) / 2) * g.size * (g.shape === 'elliptical' ? 0.45 : 0.22) }];
    for (const c of cores) {
      const gr = ctx.createRadialGradient(c.x * scale, c.y * scale, 0, c.x * scale, c.y * scale, c.r * scale);
      gr.addColorStop(0, css(mix(core, [255, 255, 255], 0.5), 0.5 * Math.min(1, g.glow)));
      gr.addColorStop(0.35, css(core, 0.18 * Math.min(1, g.glow)));
      gr.addColorStop(1, css(core, 0));
      ctx.fillStyle = gr;
      ctx.fillRect((c.x - c.r) * scale, (c.y - c.r) * scale, c.r * 2 * scale, c.r * 2 * scale);
    }
  }

  // Nebulae: soft clouds.
  for (const neb of sky.nebulae) {
    const c = rgb(neb.color);
    for (const [x, y, r] of neb.puffs) {
      const gr = ctx.createRadialGradient(x * scale, y * scale, 0, x * scale, y * scale, r * scale);
      gr.addColorStop(0, css(c, 0.22 * neb.opacity));
      gr.addColorStop(0.55, css(c, 0.09 * neb.opacity));
      gr.addColorStop(1, css(c, 0));
      ctx.fillStyle = gr;
      ctx.fillRect((x - r) * scale, (y - r) * scale, r * 2 * scale, r * 2 * scale);
    }
  }

  // A star system: its star's glow, its orbits and belts.
  if (sky.kind === 'system' && sky.system) {
    const { placed } = layoutSystem(sky.system, W, H);
    const unit = (Math.min(W, H) / 2700) * scale;
    for (const b of sky.system.bodies) {
      if (b.kind !== 'star') continue;
      const at = placed.get(b.id);
      if (!at) continue;
      const k = starKindOf(b.star);
      const c = rgb(k.fill);
      const r = (k.id === 'blue' || k.id === 'red-giant' ? 420 : k.id === 'black-hole' ? 240 : 300) * unit;
      const gr = ctx.createRadialGradient(at.x * scale, at.y * scale, 0, at.x * scale, at.y * scale, r);
      gr.addColorStop(0, css(k.id === 'black-hole' ? [255, 150, 80] : mix(c, [255, 255, 255], 0.5), 0.55));
      gr.addColorStop(0.3, css(c, 0.18));
      gr.addColorStop(1, css(c, 0));
      ctx.fillStyle = gr;
      ctx.fillRect(at.x * scale - r, at.y * scale - r, r * 2, r * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    for (const b of sky.system.bodies) {
      const at = placed.get(b.id);
      if (!at || !(at.r > 0) || b.kind === 'star') continue;
      if (b.kind === 'belt') {
        const brnd = seeded([...b.id].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 5) >>> 0);
        const n = Math.round(at.r * 1.6);
        for (let i = 0; i < n; i += 1) {
          const a = brnd() * Math.PI * 2;
          const rr = at.r + (brnd() - 0.5) * 36 * unit / scale;
          ctx.fillStyle = css([190, 180, 160], 0.35 + brnd() * 0.4);
          const s = Math.max(0.6, (0.8 + brnd() * 2.2) * unit);
          ctx.fillRect((at.cx + Math.cos(a) * rr) * scale - s / 2, (at.cy + Math.sin(a) * rr) * scale - s / 2, s, s);
        }
        continue;
      }
      if (!sky.system.orbits) continue;
      const moon = !!b.around;
      ctx.strokeStyle = css(moon ? [170, 190, 230] : [150, 180, 240], moon ? 0.22 : 0.32);
      ctx.lineWidth = Math.max(0.6, (moon ? 1.2 : 1.8) * unit);
      ctx.setLineDash(b.kind === 'comet' || b.kind === 'gate' ? [8 * unit, 8 * unit] : []);
      ctx.beginPath();
      ctx.ellipse(at.ox * scale, at.oy * scale, at.rx * scale, at.ry * scale, at.rot, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

/** The sky drawn at `scale` times the picture's size, as a new canvas. */
export function renderSky(sky: Sky, W: number, H: number, scale = 1): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(W * scale));
  c.height = Math.max(1, Math.round(H * scale));
  drawSky(c.getContext('2d')!, sky, W, H, scale);
  return c;
}
