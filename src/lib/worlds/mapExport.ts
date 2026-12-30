import { pinAssetOf } from './space';
import * as M from './maps';
import { bordersMarkup, regionsAsDrawn } from './nations';
import { assetSvg, ownHref } from './mapAssets';
import { laneMarkup, curvedLabelMarkup, decorationMarkup, decorationNameMarkup, furnitureMarkup, gridMarkup, journeysMarkup, labelPathD, legendItems, STYLE_FILTER, styleMarkup, svgDocument, wrapCopies } from './mapOverlay';
import { wrapWidth } from './routes';
import { journeysDrawnOn, type Journey } from './journeys';
import { initialsOf, typeOf, TYPE_COLOR_VAR } from './model';
import { worldFileUrl } from './store';
import type { OpenWorld } from './useWorld';

/**
 * A map saved as a picture (PNG, the size of the map's own picture, or bigger for printing): the picture in its style,
 * the grid, its visible layers' regions, decorations, labels and pins, then the map maker's furniture, as they look in
 * LiferOS. What LiferOS draws as SVG is drawn at the picture's full size, so it stays sharp when bigger.
 * Drawn in this browser; nothing is sent anywhere.
 */

const FONT: Record<M.LabelFont, string> = {
  serif: "'Iowan Old Style', 'Palatino Linotype', Georgia, serif",
  sans: "'Avenir Next', 'Segoe UI', system-ui, sans-serif",
  hand: "'Segoe Print', 'Bradley Hand', 'Comic Sans MS', cursive",
  mono: "'SF Mono', Consolas, monospace",
};

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The map’s picture couldn’t be opened.'));
    img.src = src;
  });
}

/** A CSS colour (a var() of LiferOS's) as the canvas can use it. */
function resolveColour(css: string): string {
  const probe = document.createElement('span');
  probe.style.color = css;
  probe.style.display = 'none';
  document.body.appendChild(probe);
  const out = getComputedStyle(probe).color || '#999';
  probe.remove();
  return out;
}

function patternFor(ctx: CanvasRenderingContext2D, kind: M.RegionPattern, colour: string, unit: number): CanvasPattern | string {
  if (kind === 'solid' || kind === 'none') return colour;
  const tile = document.createElement('canvas');
  const s = Math.max(6, Math.round(unit * 10));
  tile.width = s;
  tile.height = s;
  const t = tile.getContext('2d')!;
  t.strokeStyle = colour;
  t.fillStyle = colour;
  t.lineWidth = Math.max(1, unit * 1.4);
  if (kind === 'lines' || kind === 'cross') {
    t.beginPath();
    t.moveTo(0, s);
    t.lineTo(s, 0);
    if (kind === 'cross') {
      t.moveTo(0, 0);
      t.lineTo(s, s);
    }
    t.stroke();
  } else {
    t.beginPath();
    t.arc(s / 2, s / 2, Math.max(1, unit * 1.6), 0, Math.PI * 2);
    t.fill();
  }
  return ctx.createPattern(tile, 'repeat') ?? colour;
}

function drawLabel(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, st: M.LabelStyle) {
  ctx.save();
  ctx.translate(x, y);
  if (st.rotation) ctx.rotate((st.rotation * Math.PI) / 180);
  ctx.font = `${st.italic ? 'italic ' : ''}${st.bold ? 700 : 500} ${st.size}px ${FONT[st.font]}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx && st.spaced) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${st.size * 0.28}px`;
  if (st.outlineWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.strokeStyle = st.outline;
    ctx.lineWidth = (st.outlineWidth * st.size) / 14;
    ctx.strokeText(text, 0, 0);
  }
  ctx.fillStyle = st.color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** SVG markup drawn onto the canvas over the whole picture, at the canvas's own size; on a planet again a picture's width east and west, unless `repeat` is false. */
async function drawSvg(ctx: CanvasRenderingContext2D, map: M.WorldMap, inner: string, scale: number, repeat = true) {
  if (!inner) return;
  const body = repeat ? wrapCopies(map, inner) : inner;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgDocument(map, body, scale))}`);
  ctx.drawImage(img, 0, 0, map.picture.width, map.picture.height);
}

export async function renderMapPicture(map: M.WorldMap, ow: Pick<OpenWorld, 'byId' | 'mapsById' | 'world'> & { journeys?: readonly Journey[] }, scale = 1, options: { pins?: boolean; journeys?: boolean } = {}): Promise<Blob> {
  const url = await worldFileUrl(map.worldId, map.picture.fileId);
  if (!url) throw new Error('The map’s picture hasn’t reached this device yet, so it can’t be saved as a picture.');
  const img = await loadImage(url);
  const k = Math.max(1, Math.min(4, scale));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(map.picture.width * k);
  canvas.height = Math.round(map.picture.height * k);
  if (canvas.width * canvas.height > 268_000_000) throw new Error('That’s too big a picture for this browser: choose a smaller size.');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser couldn’t draw the map.');
  ctx.scale(k, k);
  ctx.imageSmoothingQuality = 'high';
  const style = map.carto?.style ?? 'plain';
  if (STYLE_FILTER[style]) ctx.filter = STYLE_FILTER[style];
  ctx.drawImage(img, 0, 0, map.picture.width, map.picture.height);
  ctx.filter = 'none';
  await drawSvg(ctx, map, (style !== 'plain' ? styleMarkup(map, style) : '') + (map.carto?.grid ? gridMarkup(map, map.carto.grid) : '') + laneMarkup(map, M.visibleLayers(map), ow.world.routeKinds ?? []), k);
  // Lines and pins at the size they'd have on a screen showing the whole map about 1,200 px across.
  const unit = Math.max(1, Math.max(map.picture.width, map.picture.height) / 1200);
  const visible = M.visibleLayers(map);
  const rank = M.layerRank(map);
  const points = M.pointMap(map);
  const byLayer = <T extends { layerId: string }>(list: T[]) => list.filter((x) => visible.has(x.layerId)).sort((a, b) => (rank.get(a.layerId) ?? 0) - (rank.get(b.layerId) ?? 0));

  const political = !!map.carto?.political;
  // On a planet, what's drawn by hand is drawn again a picture's width east and west, so it runs on past the edges.
  const wrapW = wrapWidth(map);
  const offsets = wrapW ? [-wrapW, 0, wrapW] : [0];
  for (const ox of offsets) {
  ctx.save();
  ctx.translate(ox, 0);
  for (const g of byLayer(regionsAsDrawn(map))) {
    const ring = M.ringOf(map, g, points);
    if (ring.length < 3) continue;
    const path = new Path2D();
    ring.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
    path.closePath();
    if (g.pattern !== 'none') {
      ctx.globalAlpha = g.pattern === 'solid' ? g.opacity : Math.min(1, g.opacity * 2.5);
      ctx.fillStyle = patternFor(ctx, g.pattern, g.fill, unit);
      ctx.fill(path);
    }
    ctx.globalAlpha = political && g.realm ? 0.45 : 0.9;
    ctx.strokeStyle = g.fill;
    ctx.lineWidth = 1.5 * unit;
    ctx.stroke(path);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  }
  // Borders and capitals.
  const borders = bordersMarkup(map, unit, visible);
  if (borders) await drawSvg(ctx, map, borders, k);
  // Decorations, and labels that follow a curve, as LiferOS draws them.
  // An own asset travels inside the picture (an SVG drawn as a picture loads nothing else); names under them.
  const inline = (id: string) => ownHref(id, 'inline');
  const decoName = (d: M.MapDecoration) => d.name || (d.cardId ? ow.byId.get(d.cardId)?.name ?? '' : '');
  const night = map.carto?.style === 'night';
  await drawSvg(ctx, map, byLayer(map.decorations ?? []).map((d) => decorationMarkup(d, inline)).join('') + byLayer(map.decorations ?? []).map((d) => decorationNameMarkup(d, decoName(d), night)).join('') + byLayer(map.labels).filter((l) => labelPathD(l)).map((l) => curvedLabelMarkup(l, map.id)).join(''), k);
  for (const ox of offsets) {
    ctx.save();
    ctx.translate(ox, 0);
    for (const g of byLayer(regionsAsDrawn(map))) {
      if (!g.label) continue;
      const c = M.ringCentre(M.ringOf(map, g, points));
      drawLabel(ctx, g.label.text, c.x + g.label.dx, c.y + g.label.dy, g.label.style);
    }
    for (const l of byLayer(map.labels)) if (!labelPathD(l)) drawLabel(ctx, l.text, l.x, l.y, l.style);
    ctx.restore();
  }

  const faces = new Map<string, HTMLImageElement>();
  for (const p of map.pins) {
    const pic = p.cardId ? ow.byId.get(p.cardId)?.picture : undefined;
    if (pic && !faces.has(pic)) faces.set(pic, await loadImage(pic).catch(() => null as unknown as HTMLImageElement));
  }
  for (const ox of options.pins === false ? [] : offsets) {
  ctx.save();
  ctx.translate(ox, 0);
  for (const p of byLayer(map.pins)) {
    const card = p.cardId ? ow.byId.get(p.cardId) : undefined;
    const type = card ? typeOf(ow.world, card.typeId) : undefined;
    const tone = resolveColour(p.color ? TYPE_COLOR_VAR[p.color] : type ? TYPE_COLOR_VAR[type.color] : 'var(--accent-amber)');
    const r = (M.PIN_PX[p.size] / 2) * unit;
    const name = M.nameOf(p, (id) => ow.byId.get(id)?.name, (id) => ow.mapsById.get(id)?.name);
    const look = pinAssetOf(p);
    if (look) {
      const pic = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(assetSvg(look.id, look.fill ? { fill: look.fill } : {}, Math.round(r * 2 * k)))}`);
      ctx.drawImage(pic, p.x - r, p.y - r, r * 2, r * 2);
      if (name) drawLabel(ctx, name, p.x, p.y + r + 9 * unit, { font: 'sans', size: 12 * unit, color: '#1F1A14', outline: '#FFFFFF', outlineWidth: 3, rotation: 0, bold: true });
      continue;
    }
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 2 * unit;
    ctx.strokeStyle = tone;
    ctx.stroke();
    const face = card?.picture ? faces.get(card.picture) : undefined;
    if (face) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(p.x, p.y, r - 2 * unit, 0, Math.PI * 2);
      ctx.clip();
      const s = (r - 2 * unit) * 2;
      // The middle of a 3:4 portrait.
      ctx.drawImage(face, 0, (face.naturalHeight - face.naturalWidth) / 2, face.naturalWidth, face.naturalWidth, p.x - s / 2, p.y - s / 2, s, s);
      ctx.restore();
    } else {
      ctx.fillStyle = tone;
      ctx.font = `600 ${r * 0.8}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(initialsOf(name || '?'), p.x, p.y);
    }
    if (name) drawLabel(ctx, name, p.x, p.y + r + 9 * unit, { font: 'sans', size: 12 * unit, color: '#1F1A14', outline: '#FFFFFF', outlineWidth: 3, rotation: 0, bold: true });
  }
  ctx.restore();
  }
  // Journeys: those shown on the map, as the stage draws them.
  if (options.journeys !== false && ow.journeys?.length) {
    const drawn = journeysDrawnOn(ow.journeys, map.id, { mapsById: ow.mapsById, maps: [...ow.mapsById.values()], routeKinds: ow.world.routeKinds ?? [] });
    if (drawn.length) await drawSvg(ctx, map, journeysMarkup(drawn, Math.max(1, Math.max(map.picture.width, map.picture.height) / 1200)), k);
  }
  await drawSvg(ctx, map, furnitureMarkup(map, legendItems(map, (id) => { const g = map.regions.find((x) => x.id === id); return g?.cardId ? ow.byId.get(g.cardId)?.name : undefined; }, ow.world.routeKinds ?? [])), k, false);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('This browser couldn’t make the picture.');
  return blob;
}

/** Saves a map as a picture into the person's downloads. */
export async function exportMapPicture(map: M.WorldMap, ow: OpenWorld, scale = 1, options: { journeys?: boolean } = {}): Promise<void> {
  const blob = await renderMapPicture(map, ow, scale, options);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${map.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Map'}${scale > 1 ? ` (${scale}×)` : ''}.png`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
