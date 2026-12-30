import { seeded } from './cityGeom';
import * as F from './floor';
import type { XY } from './maps';

/**
 * Drawing a floor plan on a canvas: the ground round it, the building's shadow, each room's floor with
 * its texture, the metre grid, the walls in their materials with their openings cut out, doors with their swing,
 * windows, and the rooms' names. In four looks: drawn, old parchment, blueprint and a game board. The editor draws
 * with it as it changes, and keeping a plan draws its picture with it (floorSave.ts).
 */

export interface FloorDrawOptions {
  /** Picture pixels per plan pixel. */
  scale: number;
  /** Rooms' names written even when they're labels on the map (the editor). */
  names?: boolean;
  selected?: { kind: 'room' | 'wall' | 'opening'; id: string } | null;
}

const SERIF = 'Georgia, "Times New Roman", serif';
const P = F.PX_PER_M;

function shade(c: string, amount: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1]!, 16) : 0x808080;
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  const t = amount < 0 ? 0 : 255;
  const k = Math.abs(amount);
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v + (t - v) * k))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

const polyPath = (ctx: CanvasRenderingContext2D, pts: XY[]) => {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
};
const boxOf = (pts: XY[]) => {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};

/** A room's floor, its texture drawn inside its outline. */
function drawFloor(ctx: CanvasRenderingContext2D, room: F.FloorRoom, look: F.FloorStyle, seed: number): void {
  const kind = F.floorKindOf(room.floor);
  const base = look === 'blueprint' ? '#2a5c9a' : kind.color;
  const line = look === 'blueprint' ? 'rgba(255,255,255,0.18)' : shade(base, -0.22);
  const b = boxOf(room.points);
  const rnd = seeded(seed + Math.round(b.x0 * 7 + b.y0 * 13));
  ctx.save();
  polyPath(ctx, room.points);
  ctx.fillStyle = base;
  ctx.fill();
  ctx.clip();
  ctx.strokeStyle = line;
  ctx.fillStyle = line;
  ctx.lineWidth = 1;
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const along = w >= h;
  if (look !== 'blueprint') {
    switch (kind.id) {
      case 'earth':
      case 'concrete':
        for (let i = 0; i < (w * h) / 90; i += 1) {
          ctx.globalAlpha = 0.25 + rnd() * 0.3;
          ctx.fillRect(b.x0 + rnd() * w, b.y0 + rnd() * h, 1.6, 1.6);
        }
        ctx.globalAlpha = 1;
        if (kind.id === 'concrete') for (let x = b.x0 + 3 * P; x < b.x1; x += 3 * P) ctx.strokeRect(x, b.y0 - 2, 0.1, h + 4);
        break;
      case 'rushes':
        ctx.strokeStyle = shade(base, -0.3);
        for (let i = 0; i < (w * h) / 120; i += 1) {
          const x = b.x0 + rnd() * w;
          const y = b.y0 + rnd() * h;
          const a = rnd() * Math.PI;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(a) * 9, y + Math.sin(a) * 9);
          ctx.stroke();
        }
        break;
      case 'flagstones': {
        const row = 0.8 * P;
        for (let y = b.y0; y < b.y1; y += row) {
          let x = b.x0 - rnd() * row;
          ctx.strokeRect(b.x0 - 2, y, w + 4, 0.1);
          while (x < b.x1) {
            const cw = (0.6 + rnd() * 0.7) * P;
            ctx.beginPath();
            ctx.moveTo(x, y);
            ctx.lineTo(x, y + row);
            ctx.stroke();
            x += cw;
          }
        }
        break;
      }
      case 'cobbles':
        for (let y = b.y0; y < b.y1; y += 0.25 * P)
          for (let x = b.x0 + ((y / (0.25 * P)) % 2) * 0.12 * P; x < b.x1; x += 0.25 * P) {
            ctx.beginPath();
            ctx.arc(x, y, 0.1 * P, 0, Math.PI * 2);
            ctx.stroke();
          }
        break;
      case 'planks': {
        const step = 0.2 * P;
        for (let v = along ? b.y0 : b.x0; v < (along ? b.y1 : b.x1); v += step) {
          ctx.beginPath();
          if (along) {
            ctx.moveTo(b.x0, v);
            ctx.lineTo(b.x1, v);
          } else {
            ctx.moveTo(v, b.y0);
            ctx.lineTo(v, b.y1);
          }
          ctx.stroke();
          // Ends of planks, staggered.
          for (let u = (along ? b.x0 : b.y0) + rnd() * 2 * P; u < (along ? b.x1 : b.y1); u += (1.8 + rnd()) * P) {
            ctx.beginPath();
            if (along) {
              ctx.moveTo(u, v);
              ctx.lineTo(u, v + step);
            } else {
              ctx.moveTo(v, u);
              ctx.lineTo(v + step, u);
            }
            ctx.stroke();
          }
        }
        break;
      }
      case 'parquet': {
        const s = 0.4 * P;
        for (let y = b.y0; y < b.y1; y += s)
          for (let x = b.x0; x < b.x1; x += s) {
            const flipBlock = (Math.round((x - b.x0) / s) + Math.round((y - b.y0) / s)) % 2 === 0;
            for (let k = 1; k < 3; k += 1) {
              ctx.beginPath();
              if (flipBlock) {
                ctx.moveTo(x + (s / 3) * k, y);
                ctx.lineTo(x + (s / 3) * k, y + s);
              } else {
                ctx.moveTo(x, y + (s / 3) * k);
                ctx.lineTo(x + s, y + (s / 3) * k);
              }
              ctx.stroke();
            }
            ctx.strokeRect(x, y, s, s);
          }
        break;
      }
      case 'tiles':
      case 'linoleum': {
        const s = (kind.id === 'tiles' ? 0.3 : 0.45) * P;
        ctx.globalAlpha = kind.id === 'tiles' ? 1 : 0.5;
        for (let x = b.x0; x < b.x1; x += s) ctx.fillRect(x, b.y0, 0.8, h);
        for (let y = b.y0; y < b.y1; y += s) ctx.fillRect(b.x0, y, w, 0.8);
        ctx.globalAlpha = 1;
        break;
      }
      case 'chequer': {
        const s = 0.5 * P;
        ctx.fillStyle = shade(base, -0.55);
        for (let y = b.y0; y < b.y1; y += s) for (let x = b.x0; x < b.x1; x += s) if ((Math.round((x - b.x0) / s) + Math.round((y - b.y0) / s)) % 2) ctx.fillRect(x, y, s, s);
        break;
      }
      case 'carpet': {
        const inset = 0.35 * P;
        ctx.strokeStyle = '#d4b25a';
        ctx.lineWidth = 2;
        ctx.strokeRect(b.x0 + inset, b.y0 + inset, w - inset * 2, h - inset * 2);
        ctx.strokeRect(b.x0 + inset * 1.5, b.y0 + inset * 1.5, w - inset * 3, h - inset * 3);
        ctx.fillStyle = shade(base, 0.12);
        for (let y = b.y0 + inset * 2.5; y < b.y1 - inset * 2; y += 0.6 * P)
          for (let x = b.x0 + inset * 2.5; x < b.x1 - inset * 2; x += 0.6 * P) {
            ctx.beginPath();
            ctx.moveTo(x, y - 4);
            ctx.lineTo(x + 4, y);
            ctx.lineTo(x, y + 4);
            ctx.lineTo(x - 4, y);
            ctx.fill();
          }
        break;
      }
      case 'marble': {
        ctx.strokeStyle = 'rgba(120,115,108,0.35)';
        for (let i = 0; i < (w * h) / 9000 + 2; i += 1) {
          ctx.beginPath();
          const x = b.x0 + rnd() * w;
          const y = b.y0 + rnd() * h;
          ctx.moveTo(x, y);
          ctx.bezierCurveTo(x + rnd() * 60, y + rnd() * 30 - 15, x + rnd() * 90, y + rnd() * 40 - 20, x + 60 + rnd() * 80, y + rnd() * 50 - 25);
          ctx.stroke();
        }
        const s = 1 * P;
        ctx.strokeStyle = 'rgba(150,145,138,0.4)';
        for (let x = b.x0; x < b.x1; x += s) ctx.strokeRect(x, b.y0 - 2, 0.1, h + 4);
        for (let y = b.y0; y < b.y1; y += s) ctx.strokeRect(b.x0 - 2, y, w + 4, 0.1);
        break;
      }
      case 'deck': {
        const s = 1 * P;
        for (let x = b.x0; x < b.x1; x += s) ctx.fillRect(x, b.y0, 1.2, h);
        for (let y = b.y0; y < b.y1; y += s) ctx.fillRect(b.x0, y, w, 1.2);
        ctx.fillStyle = shade(base, 0.25);
        for (let y = b.y0; y < b.y1; y += s) for (let x = b.x0; x < b.x1; x += s) for (const [dx, dy] of [[4, 4], [s - 4, 4], [4, s - 4], [s - 4, s - 4]]) ctx.fillRect(x + dx! - 1, y + dy! - 1, 2, 2);
        break;
      }
      case 'grating': {
        const s = 0.2 * P;
        ctx.globalAlpha = 0.6;
        for (let v = -h; v < w; v += s) {
          ctx.beginPath();
          ctx.moveTo(b.x0 + v, b.y0);
          ctx.lineTo(b.x0 + v + h, b.y1);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(b.x0 + v + h, b.y0);
          ctx.lineTo(b.x0 + v, b.y1);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        break;
      }
    }
  }
  ctx.restore();
}

/** The ground round the building. */
function drawOutside(ctx: CanvasRenderingContext2D, plan: F.FloorPlan): void {
  const o = F.outsideOf(plan.outside);
  ctx.fillStyle = plan.style === 'blueprint' ? '#1f4e8c' : o.color;
  ctx.fillRect(0, 0, plan.width, plan.height);
  if (plan.style === 'blueprint') return;
  const rnd = seeded(plan.seed + 3);
  if (o.id === 'grass') {
    ctx.strokeStyle = shade(o.color, -0.18);
    ctx.lineWidth = 1.2;
    for (let i = 0; i < (plan.width * plan.height) / 700; i += 1) {
      const x = rnd() * plan.width;
      const y = rnd() * plan.height;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 1.5, y - 5);
      ctx.stroke();
    }
  } else if (o.id === 'street' || o.id === 'yard' || o.id === 'rock') {
    ctx.fillStyle = shade(o.color, -0.15);
    const s = o.id === 'street' ? 0.25 * P : 0.8 * P;
    for (let y = 0; y < plan.height; y += s) for (let x = ((y / s) % 2) * (s / 2); x < plan.width; x += s) if (rnd() < 0.7) ctx.fillRect(x + 1, y + 1, s - 3, s - 3);
  } else if (o.id === 'space') {
    for (let i = 0; i < (plan.width * plan.height) / 1600; i += 1) {
      ctx.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.7})`;
      ctx.fillRect(rnd() * plan.width, rnd() * plan.height, rnd() < 0.1 ? 2 : 1, rnd() < 0.1 ? 2 : 1);
    }
  } else if (o.id === 'water') {
    ctx.strokeStyle = shade(o.color, 0.2);
    for (let i = 0; i < (plan.width * plan.height) / 3000; i += 1) {
      const x = rnd() * plan.width;
      const y = rnd() * plan.height;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 6, y - 4, x + 12, y);
      ctx.stroke();
    }
  } else if (o.id === 'sand' || o.id === 'snow') {
    for (let i = 0; i < (plan.width * plan.height) / 160; i += 1) {
      ctx.fillStyle = shade(o.color, (rnd() - 0.5) * 0.2);
      ctx.fillRect(rnd() * plan.width, rnd() * plan.height, 1.5, 1.5);
    }
  }
}

/** A wall's pieces between its openings, as [from, to] along it (0 to 1). */
export function wallPieces(wall: F.FloorWall, openings: F.FloorOpening[]): [number, number][] {
  const len = F.wallLength(wall) || 1;
  const gaps = openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => {
      const half = (o.width * P) / 2 / len;
      return [Math.max(0, o.t - half), Math.min(1, o.t + half)] as [number, number];
    })
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  let at = 0;
  for (const [a, b] of gaps) {
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < 1) out.push([at, 1]);
  return out;
}

function drawWalls(ctx: CanvasRenderingContext2D, plan: F.FloorPlan, sel: FloorDrawOptions['selected']): void {
  const blue = plan.style === 'blueprint';
  for (const w of plan.walls) {
    const mat = F.wallMaterialOf(w.material);
    const thick = w.thick ? F.WALL_PX.thick : F.WALL_PX.thin;
    const colour = blue ? '#ffffff' : plan.style === 'game' ? '#1e1b18' : mat.color;
    for (const [a, b] of wallPieces(w, plan.openings)) {
      const p = F.wallPoint(w, a);
      const q = F.wallPoint(w, b);
      ctx.strokeStyle = colour;
      ctx.lineWidth = thick;
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
      // Stone and brick show their courses.
      if (!blue && w.thick && (mat.id === 'stone' || mat.id === 'brick') && plan.style !== 'game') {
        ctx.strokeStyle = shade(mat.color, 0.25);
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    if (sel?.kind === 'wall' && sel.id === w.id) {
      ctx.strokeStyle = 'rgba(94,106,210,0.9)';
      ctx.lineWidth = thick + 6;
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(w.a.x, w.a.y);
      ctx.lineTo(w.b.x, w.b.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
}

function drawOpenings(ctx: CanvasRenderingContext2D, plan: F.FloorPlan, sel: FloorDrawOptions['selected']): void {
  const blue = plan.style === 'blueprint';
  const ink = blue ? '#ffffff' : '#2b2320';
  for (const o of plan.openings) {
    const w = plan.walls.find((x) => x.id === o.wallId);
    if (!w) continue;
    const len = F.wallLength(w) || 1;
    const ux = (w.b.x - w.a.x) / len;
    const uy = (w.b.y - w.a.y) / len;
    const nx = -uy * (o.flip ? -1 : 1);
    const ny = ux * (o.flip ? -1 : 1);
    const c = F.wallPoint(w, o.t);
    const half = (o.width * P) / 2;
    const a = { x: c.x - ux * half, y: c.y - uy * half };
    const b = { x: c.x + ux * half, y: c.y + uy * half };
    const thick = w.thick ? F.WALL_PX.thick : F.WALL_PX.thin;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.6;
    const line = (p: XY, q: XY) => {
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(q.x, q.y);
      ctx.stroke();
    };
    switch (o.kind) {
      case 'window': {
        // The wall goes on, thinner, with glass in it.
        ctx.strokeStyle = blue ? '#ffffff' : F.wallMaterialOf(w.material).color;
        ctx.lineWidth = Math.max(2, thick * 0.35);
        line(a, b);
        ctx.strokeStyle = blue ? '#cfe3ff' : '#8fc3e6';
        ctx.lineWidth = Math.max(2, thick * 0.5);
        line({ x: a.x + ux * 2, y: a.y + uy * 2 }, { x: b.x - ux * 2, y: b.y - uy * 2 });
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1;
        line({ x: a.x + nx * thick * 0.5, y: a.y + ny * thick * 0.5 }, { x: a.x - nx * thick * 0.5, y: a.y - ny * thick * 0.5 });
        line({ x: b.x + nx * thick * 0.5, y: b.y + ny * thick * 0.5 }, { x: b.x - nx * thick * 0.5, y: b.y - ny * thick * 0.5 });
        break;
      }
      case 'door':
      case 'double': {
        const leaves = o.kind === 'double' ? [[a, 1], [b, -1]] : [[a, 1]];
        for (const [hinge, dir] of leaves as [XY, number][]) {
          const r = o.kind === 'double' ? half : half * 2;
          const open = { x: hinge.x + nx * r, y: hinge.y + ny * r };
          line(hinge, open);
          ctx.lineWidth = 0.9;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          const start = Math.atan2(ny, nx);
          const end = Math.atan2(uy * dir, ux * dir);
          ctx.arc(hinge.x, hinge.y, r, Math.min(start, end), Math.max(start, end), Math.abs(end - start) > Math.PI);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.lineWidth = 1.6;
        }
        break;
      }
      case 'sliding':
        ctx.lineWidth = 3;
        line({ x: a.x + nx * 3, y: a.y + ny * 3 }, { x: c.x + nx * 3 + ux * 4, y: c.y + ny * 3 + uy * 4 });
        line({ x: b.x - nx * 3, y: b.y - ny * 3 }, { x: c.x - nx * 3 - ux * 4, y: c.y - ny * 3 - uy * 4 });
        break;
      case 'secret':
        // Drawn as wall, with a dashed line only the plan shows.
        ctx.strokeStyle = blue ? '#ffffff' : F.wallMaterialOf(w.material).color;
        ctx.lineWidth = thick;
        line(a, b);
        ctx.strokeStyle = '#c0392b';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        line({ x: a.x + nx * thick, y: a.y + ny * thick }, { x: b.x + nx * thick, y: b.y + ny * thick });
        ctx.setLineDash([]);
        break;
      case 'portcullis': {
        ctx.lineWidth = 1.4;
        for (let k = 0; k <= 6; k += 1) {
          const p = { x: a.x + ux * ((half * 2 * k) / 6), y: a.y + uy * ((half * 2 * k) / 6) };
          line({ x: p.x + nx * thick * 0.5, y: p.y + ny * thick * 0.5 }, { x: p.x - nx * thick * 0.5, y: p.y - ny * thick * 0.5 });
        }
        line(a, b);
        break;
      }
      case 'airlock':
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#e0b84a';
        line({ x: a.x + nx * thick, y: a.y + ny * thick }, { x: b.x + nx * thick, y: b.y + ny * thick });
        line({ x: a.x - nx * thick, y: a.y - ny * thick }, { x: b.x - nx * thick, y: b.y - ny * thick });
        ctx.strokeStyle = ink;
        ctx.lineWidth = 1.4;
        line(a, b);
        break;
      case 'arch':
        ctx.fillStyle = blue ? '#ffffff' : F.wallMaterialOf(w.material).color;
        for (const p of [a, b]) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, thick * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
    }
    if (sel?.kind === 'opening' && sel.id === o.id) {
      ctx.strokeStyle = 'rgba(94,106,210,0.9)';
      ctx.lineWidth = 3;
      ctx.strokeRect(c.x - half - 4, c.y - half - 4, half * 2 + 8, half * 2 + 8);
    }
  }
}

function drawNames(ctx: CanvasRenderingContext2D, plan: F.FloorPlan, force = false): void {
  if (plan.names !== 'picture' && !force) return;
  const blue = plan.style === 'blueprint';
  for (const r of plan.rooms) {
    const name = F.roomName(r);
    const b = boxOf(r.points);
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const size = Math.max(10, Math.min(0.55 * P, w / (name.length * 0.62), h / 3));
    const c = F.roomCentre(r.points);
    ctx.font = `${r.kind === 'corridor' ? 'italic ' : ''}600 ${size}px ${SERIF}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = Math.max(2, size * 0.18);
    ctx.strokeStyle = blue ? '#1f4e8c' : 'rgba(245,239,226,0.85)';
    ctx.fillStyle = blue ? '#ffffff' : '#2b2320';
    ctx.strokeText(name, c.x, c.y);
    ctx.fillText(name, c.x, c.y);
    // Its area under its name, in square metres.
    if (h > size * 3.2) {
      ctx.font = `${size * 0.6}px ${SERIF}`;
      const area = `${Math.round(F.roomAreaM2(r.points))} m²`;
      ctx.strokeText(area, c.x, c.y + size * 0.95);
      ctx.fillText(area, c.x, c.y + size * 0.95);
    }
  }
}

/** Draws a whole plan (in the plan's pixels: scale the context first for another size). */
export function drawFloorPlan(ctx: CanvasRenderingContext2D, plan: F.FloorPlan, o: FloorDrawOptions = { scale: 1 }): void {
  ctx.save();
  if (plan.style === 'parchment') ctx.filter = 'sepia(0.55) saturate(0.85) contrast(0.95)';
  drawOutside(ctx, plan);
  // The building's shadow.
  if (plan.style !== 'blueprint') {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (const r of plan.rooms) {
      polyPath(ctx, r.points.map((p) => ({ x: p.x + 6, y: p.y + 8 })));
      ctx.fill();
    }
    ctx.restore();
  }
  for (const r of plan.rooms) drawFloor(ctx, r, plan.style, plan.seed);
  if (plan.grid) {
    ctx.strokeStyle = plan.style === 'blueprint' ? 'rgba(255,255,255,0.18)' : 'rgba(40,32,24,0.14)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= plan.width; x += P) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, plan.height);
      ctx.stroke();
    }
    for (let y = 0; y <= plan.height; y += P) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(plan.width, y);
      ctx.stroke();
    }
  }
  if (o.selected?.kind === 'room') {
    const r = plan.rooms.find((x) => x.id === o.selected!.id);
    if (r) {
      polyPath(ctx, r.points);
      ctx.fillStyle = 'rgba(94,106,210,0.16)';
      ctx.fill();
    }
  }
  drawWalls(ctx, plan, o.selected);
  drawOpenings(ctx, plan, o.selected);
  drawNames(ctx, plan, o.names);
  ctx.restore();
}

/** A plan drawn on a canvas of its own, at a scale. */
export function renderFloorPlan(plan: F.FloorPlan, scale = 1): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(plan.width * scale);
  canvas.height = Math.round(plan.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  drawFloorPlan(ctx, plan, { scale });
  return canvas;
}
