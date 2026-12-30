// Makes the desktop app's icons from LiferOS's logo (public/liferos-logo.svg): PNGs for the window and the tray, and
// a Windows .ico with every size Windows asks for (PNG entries, which Windows Vista and later read). Run again when
// the logo changes:  node scripts/desktop-icons.mjs

import fs from 'node:fs';
import path from 'node:path';
import { CHROME, ROOT, puppeteer } from '../tests/helpers.mjs';

const OUT = path.join(ROOT, 'desktop', 'icons');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256, 512];
fs.mkdirSync(OUT, { recursive: true });

const svg = fs.readFileSync(path.join(ROOT, 'public', 'liferos-logo.svg'), 'utf8');
const browser = await puppeteer().launch({ executablePath: CHROME, headless: true });
const page = await browser.newPage();
const pngs = new Map();
for (const size of SIZES) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  // Small sizes get a little less margin, so the thin lines stay visible.
  const inset = size <= 32 ? 0 : Math.round(size * 0.04);
  await page.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;padding:${inset}px;box-sizing:border-box">${svg.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  pngs.set(size, png);
  fs.writeFileSync(path.join(OUT, `icon-${size}.png`), png);
}
await browser.close();
fs.copyFileSync(path.join(OUT, 'icon-512.png'), path.join(OUT, 'icon.png'));

// icon.ico: a 6-byte header, a 16-byte entry per size, then the PNGs.
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = 6 + 16 * sizes.length;
const entries = sizes.map((size) => {
  const png = pngs.get(size);
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0);
  entry.writeUInt8(size === 256 ? 0 : size, 1);
  entry.writeUInt8(0, 2);
  entry.writeUInt8(0, 3);
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += png.length;
  return entry;
});
fs.writeFileSync(path.join(OUT, 'icon.ico'), Buffer.concat([header, ...entries, ...sizes.map((s) => pngs.get(s))]));
console.log(`Icons in ${path.relative(ROOT, OUT)}: ${SIZES.join(', ')} px and icon.ico`);
