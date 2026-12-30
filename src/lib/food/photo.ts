/**
 * A food photo made small for reading: at most 1,568 px on its longest side, as a JPEG (about 200 to 500 KB):
 * the most Claude reads before it shrinks a picture itself, so the plate's edge, the cutlery and a label stay sharp enough
 * to judge amounts by (1,024 px lost them). It goes to The Business only; it's never saved online.
 */
export const PHOTO_SIDE = 1568;

export async function shrinkPhoto(file: Blob, side = PHOTO_SIDE, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That isn’t a photo.');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('That photo couldn’t be opened.'));
      i.src = url;
    });
    const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('That photo couldn’t be made smaller here.');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}
