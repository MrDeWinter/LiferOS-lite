import type { SocialMedia } from './types';

/**
 * Pictures for posts: what is accepted into the library, and making one small enough for a network (Bluesky takes
 * about 1 MB; the website's functions take about 6 MB a request).
 */

export const PICTURE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;

export const isPictureType = (type: string) => (PICTURE_TYPES as readonly string[]).includes(type);

/** What's wrong with a file as a picture for the library, in words; null when it's fine. */
export function pictureProblem(file: { name: string; type: string; size: number }): string | null {
  if (!isPictureType(file.type)) return `“${file.name}” isn’t a JPEG, PNG, GIF or WebP picture.`;
  if (file.size > MAX_PICTURE_BYTES) return `“${file.name}” is bigger than 20 MB.`;
  if (file.size === 0) return `“${file.name}” is empty.`;
  return null;
}

export async function describePicture(file: File): Promise<Pick<SocialMedia, 'width' | 'height'>> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return {};
  }
}

const MAX_SIDE = 2048;

/** Whether neither side is longer than this (true where the picture can't be measured here: it is then left as it is). */
async function fitsSide(blob: Blob, side: number): Promise<boolean> {
  try {
    const bitmap = await createImageBitmap(blob);
    const fits = Math.max(bitmap.width, bitmap.height) <= side;
    bitmap.close();
    return fits;
  } catch {
    return true;
  }
}

/**
 * The picture as a network will take it: unchanged if it already fits, otherwise re-drawn smaller (a JPEG, or a WebP
 * when it needs transparency) until it fits `maxBytes`. An animated GIF can't be re-drawn without losing its
 * movement, so one that's too big is refused in words instead.
 */
export async function pictureWithin(blob: Blob, maxBytes: number, accepts: readonly string[], maxSide?: number): Promise<{ blob: Blob; type: string }> {
  if (blob.size <= maxBytes && accepts.includes(blob.type) && (maxSide === undefined || (await fitsSide(blob, maxSide)))) return { blob, type: blob.type };
  if (blob.type === 'image/gif' && accepts.includes('image/gif')) throw new Error('That GIF is too big for this network. Use a smaller one.');
  if (blob.type === 'image/gif' && !accepts.includes('image/gif')) throw new Error('This network doesn’t take GIFs.');
  const bitmap = await createImageBitmap(blob);
  let scale = Math.min(1, (maxSide ?? MAX_SIDE) / Math.max(bitmap.width, bitmap.height));
  const type = blob.type === 'image/png' && accepts.includes('image/webp') ? 'image/webp' : accepts.includes('image/jpeg') ? 'image/jpeg' : accepts[0]!;
  try {
    for (let round = 0; round < 8; round += 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser can’t make the picture smaller.');
      if (type === 'image/jpeg') {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.9, 0.8, 0.7, 0.6]) {
        const out = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
        if (out && out.size <= maxBytes) return { blob: out, type };
      }
      scale *= 0.75;
    }
  } finally {
    bitmap.close();
  }
  throw new Error('LiferOS couldn’t make that picture small enough for this network.');
}

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  // In slices, so a big picture doesn't overflow the call's argument limit.
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
