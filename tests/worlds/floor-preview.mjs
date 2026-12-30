// A look at generated floor plans: every kind of building, in each theme and class, drawn on one sheet.
// Not a test: a picture to look at while building (tests/.out/worlds/floor/preview-*.png). Run: node tests/worlds/floor-preview.mjs
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, outDir, puppeteer as loadPuppeteer } from '../helpers.mjs';

const { createServer } = await import('vite');
const shots = outDir('worlds', 'floor');
const server = await createServer({ configFile: false, root: ROOT, resolve: { alias: { '@': path.join(ROOT, 'src') } }, server: { port: 5179, strictPort: true, watch: null }, logLevel: 'error' });
await server.listen();
const puppeteer = loadPuppeteer();
const browser = await puppeteer.launch({ headless: true, executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
try {
  const page = await browser.newPage();
  await page.goto('http://localhost:5179/src/lib/worlds/floor.ts', { waitUntil: 'domcontentloaded' });
  const sets = [
    ['keep', 'medieval', 'grand', 0], ['manor', 'wartime', 'wealthy', 0], ['inn', 'fantasy', 'common', 0], ['cottage', 'medieval', 'poor', 0],
    ['starship', 'scifi', 'wealthy', 0], ['apartment', 'modern', 'common', 0], ['hospital', 'wartime', 'common', 0], ['temple', 'fantasy', 'wealthy', 0],
    ['manor', 'medieval', 'grand', 1], ['keep', 'medieval', 'grand', -1], ['barracks', 'wartime', 'common', 0], ['shop', 'scifi', 'common', 0],
  ];
  const urls = await page.evaluate(async (list) => {
    const G = await import('/src/lib/worlds/floorGen.ts');
    const R = await import('/src/lib/worlds/floorRender.ts');
    const Fu = await import('/src/lib/worlds/floorFurnish.ts');
    const O = await import('/src/lib/worlds/mapOverlay.ts');
    const A = await import('/src/lib/worlds/mapAssets.ts');
    const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
    const out = [];
    for (const [kind, theme, cls, storey] of list) {
      const p = G.generateFloor({ kind, theme, class: cls, upper: 1, cellar: true }, 42, storey);
      const style = out.length === 3 ? 'parchment' : out.length === 6 ? 'blueprint' : out.length === 10 ? 'game' : 'drawn';
      const k = Math.min(1, 1100 / Math.max(p.width, p.height));
      const base = R.renderFloorPlan({ ...p, style }, k);
      const decos = Fu.furnish(p, 42, { people: true });
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${base.width}" height="${base.height}" viewBox="0 0 ${p.width} ${p.height}">${decos.map((d) => O.decorationMarkup(d)).join('')}</svg>`;
      const over = await load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg));
      base.getContext('2d').drawImage(over, 0, 0);
      out.push({ name: `${kind} · ${theme} · ${cls} · storey ${storey}`, rooms: p.rooms.length, walls: p.walls.length, openings: p.openings.length, furniture: decos.length, url: base.toDataURL('image/png') });
    }
    // Every indoor asset on one sheet.
    const indoor = A.MAP_ASSETS.filter((a) => a.indoor);
    const cols = 12;
    const cell = 110;
    let sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * cell}" height="${Math.ceil(indoor.length / cols) * cell}"><rect width="100%" height="100%" fill="#efe7d6"/>`;
    indoor.forEach((a, i) => { const x = (i % cols) * cell; const y = Math.floor(i / cols) * cell; sheet += `<g transform="translate(${x + 15} ${y + 2}) scale(0.8)">${A.assetMarkup(a.id)}</g><text x="${x + cell / 2}" y="${y + cell - 8}" font-size="10" font-family="sans-serif" text-anchor="middle">${a.name.replace(/&/g, '&amp;')}</text>`; });
    sheet += '</svg>';
    const img = await load('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(sheet));
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d').drawImage(img, 0, 0);
    out.push({ name: `sheet of ${indoor.length} indoor assets`, rooms: 0, walls: 0, openings: 0, furniture: indoor.length, url: c.toDataURL('image/png') });
    if (false) {
    }
    return out;
  }, sets);
  urls.forEach((u, i) => {
    fs.writeFileSync(path.join(shots, `preview-${i + 1}.png`), Buffer.from(u.url.split(',')[1], 'base64'));
    console.log(`${i + 1}: ${u.name} — ${u.rooms} rooms, ${u.walls} walls, ${u.openings} openings, ${u.furniture} furniture`);
  });
} finally {
  await browser.close();
  await server.close();
}
