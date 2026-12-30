/**
 * Pictures people add to pages, slides and cards are kept inside them (as
 * data URLs), and online they travel with every save. So a large photo is
 * made smaller first: at most 1600 px on its longest side, as WebP (JPEG
 * where the browser can't). GIFs and SVGs are kept as they are, so they still
 * move and stay sharp; a picture that's already small is left alone.
 */

const MAX_SIDE = 1600;
const SMALL_ENOUGH = 300 * 1024;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Couldn’t read the picture.')));
    reader.onerror = () => reject(reader.error ?? new Error('Couldn’t read the picture.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Couldn’t open the picture.'));
    img.src = src;
  });
}

/** A profile picture's side in pixels: sharp in the Temple's 96 px portrait on a high-resolution screen. */
const PICTURE_SIDE = 192;

/**
 * A photo as a profile picture: the middle square of it, 192 px, as WebP (JPEG where the browser can't), small
 * enough for `limit` characters as a data URL (about 10 KB; it rides in the person's profile). Rejects with a plain
 * sentence for a file that isn't a picture or can't be made that small.
 */
export async function profilePicture(file: File, limit: number): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That isn’t a picture. Choose a photo (JPEG, PNG, WebP, HEIC…).');
  const img = await loadImage(await readAsDataUrl(file)).catch(() => {
    throw new Error('That picture couldn’t be opened here. Try a JPEG or PNG.');
  });
  const side = Math.min(img.naturalWidth, img.naturalHeight);
  if (!side) throw new Error('That picture is empty.');
  const canvas = document.createElement('canvas');
  canvas.width = PICTURE_SIDE;
  canvas.height = PICTURE_SIDE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser couldn’t make the picture smaller.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, PICTURE_SIDE, PICTURE_SIDE);
  for (const quality of [0.86, 0.74, 0.6, 0.45]) {
    let url = canvas.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= limit) return url;
  }
  throw new Error('That picture couldn’t be made small enough. Try a simpler one.');
}

/**
 * A picture for a world's card (Pages → Worlds): the middle 3 by 4 of it, 360 by 480 px, as WebP (JPEG where the
 * browser can't), within `limit` characters as a data URL: it rides in the card.
 */
export async function cardPicture(file: File, limit: number): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That isn’t a picture. Choose a JPEG, PNG or WebP.');
  const img = await loadImage(await readAsDataUrl(file)).catch(() => {
    throw new Error('That picture couldn’t be opened here. Try a JPEG or PNG.');
  });
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error('That picture is empty.');
  // The largest 3:4 piece from its middle.
  const cropW = Math.min(w, (h * 3) / 4);
  const cropH = (cropW * 4) / 3;
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser couldn’t make the picture smaller.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, 360, 480);
  for (const quality of [0.84, 0.72, 0.6, 0.48]) {
    let url = canvas.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= limit) return url;
  }
  throw new Error('That picture couldn’t be made small enough. Try a simpler one.');
}

/** A story's cover (Pages → Worlds → Writing): the middle 2 by 3 of a picture, 320 by 480 px, within `limit` characters. */
export async function coverPicture(file: File, limit: number): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That isn’t a picture. Choose a JPEG, PNG or WebP.');
  const img = await loadImage(await readAsDataUrl(file)).catch(() => {
    throw new Error('That picture couldn’t be opened here. Try a JPEG or PNG.');
  });
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  if (!w || !h) throw new Error('That picture is empty.');
  const cropW = Math.min(w, (h * 2) / 3);
  const cropH = (cropW * 3) / 2;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser couldn’t make the picture smaller.');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, (w - cropW) / 2, (h - cropH) / 2, cropW, cropH, 0, 0, 320, 480);
  for (const quality of [0.84, 0.72, 0.6, 0.48]) {
    let url = canvas.toDataURL('image/webp', quality);
    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
    if (url.length <= limit) return url;
  }
  throw new Error('That picture couldn’t be made small enough. Try a simpler one.');
}

const canvasBlob =(canvas: HTMLCanvasElement, type: string, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/**
 * A picture for a world's map (Pages → Worlds → Maps): at most `side` px on its longest side, as WebP (JPEG where the
 * browser can't), kept as a file of the world; plus a small copy (480 px, a data URL within `thumbLimit`) for lists.
 * A map's detail matters, so it's only made smaller when it's bigger than that.
 */
export async function mapPicture(file: Blob, side: number, thumbLimit: number): Promise<{ blob: Blob; width: number; height: number; thumb: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('That isn’t a picture a map can be drawn on. Choose a JPEG, PNG or WebP.');
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url).catch(() => {
      throw new Error('That picture couldn’t be opened here. Try a JPEG or PNG.');
    });
    const w0 = img.naturalWidth;
    const h0 = img.naturalHeight;
    if (!w0 || !h0) throw new Error('That picture is empty.');
    const scale = Math.min(1, side / Math.max(w0, h0));
    const width = Math.max(1, Math.round(w0 * scale));
    const height = Math.max(1, Math.round(h0 * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser couldn’t prepare the picture.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);
    let blob = await canvasBlob(canvas, 'image/webp', 0.88);
    if (!blob || blob.type !== 'image/webp') blob = await canvasBlob(canvas, 'image/jpeg', 0.9);
    if (!blob) throw new Error('This browser couldn’t prepare the picture.');
    // A small original (a PNG drawn in an app) can be smaller than its WebP: keep whichever is smaller.
    if (scale === 1 && (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp') && file.size < blob.size) blob = file;
    const t = Math.min(1, 480 / Math.max(width, height));
    const small = document.createElement('canvas');
    small.width = Math.max(1, Math.round(width * t));
    small.height = Math.max(1, Math.round(height * t));
    small.getContext('2d')?.drawImage(canvas, 0, 0, small.width, small.height);
    let thumb = '';
    for (const quality of [0.78, 0.6, 0.45, 0.3]) {
      let u = small.toDataURL('image/webp', quality);
      if (!u.startsWith('data:image/webp')) u = small.toDataURL('image/jpeg', quality);
      if (u.length <= thumbLimit) {
        thumb = u;
        break;
      }
    }
    return { blob, width, height, thumb };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A blank sheet to draw a map on with regions and labels alone: warm paper with a faint grain. */
export async function blankSheet(width: number, height: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser couldn’t make a sheet.');
  const g = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.2, width / 2, height / 2, Math.max(width, height) * 0.75);
  g.addColorStop(0, '#F3EAD7');
  g.addColorStop(1, '#E2D3B3');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  // The same grain every time (no randomness): a sheet looks alike on every device.
  let seed = 7;
  const next = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = 'rgba(90, 70, 40, 0.035)';
  for (let i = 0; i < (width * height) / 900; i += 1) ctx.fillRect(next() * width, next() * height, 2, 2);
  const blob = await canvasBlob(canvas, 'image/webp', 0.85) ?? (await canvasBlob(canvas, 'image/jpeg', 0.9));
  if (!blob) throw new Error('This browser couldn’t make a sheet.');
  return blob;
}

/** The file as a data URL, made smaller first if it's a large photo. */
export async function imageToDataUrl(file: File): Promise<string> {
  const original = await readAsDataUrl(file);
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.type === 'image/svg+xml') return original;
  try {
    const img = await loadImage(original);
    const longest = Math.max(img.naturalWidth, img.naturalHeight);
    const scale = Math.min(1, MAX_SIDE / longest);
    if (scale === 1 && file.size <= SMALL_ENOUGH) return original;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return original;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    let smaller = canvas.toDataURL('image/webp', 0.82);
    if (!smaller.startsWith('data:image/webp')) smaller = canvas.toDataURL('image/jpeg', 0.85);
    return smaller.length < original.length ? smaller : original;
  } catch {
    return original;
  }
}
