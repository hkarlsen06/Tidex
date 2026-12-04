// Chat image encoding, as ImageCompressor.compress does on iOS: always JPEG, the long side at
// most 1568 px, under 1.5 MB, quality from 0.8 down to 0.45 in 0.1 steps, then the long
// side shrinks by 0.85 (not below 512 px) and the qualities run again.

const MAX_DIMENSION = 1568;
const MIN_DIMENSION = 512;
const MAX_BYTES = 1_500_000;
const START_QUALITY = 0.8;
const MIN_QUALITY = 0.45;
const DOWNSCALE = 0.85;

export const MAX_IMAGES_PER_MESSAGE = 4;

export type EncodedImage = { blob: Blob; width: number; height: number; mimeType: "image/jpeg" };

function qualities(): number[] {
  const list = [START_QUALITY];
  let q = START_QUALITY;
  while (q > MIN_QUALITY) {
    const next = Math.max(MIN_QUALITY, Math.round((q - 0.1) * 100) / 100);
    if (next >= q) break;
    list.push(next);
    q = next;
  }
  return list;
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
}

/** The file as a JPEG the server accepts, or null when the browser can't decode it. */
export async function encodeImage(file: Blob): Promise<EncodedImage | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const longSide = Math.max(bitmap.width, bitmap.height);
    if (longSide === 0) return null;
    let limit = Math.min(longSide, MAX_DIMENSION);
    const canvas = document.createElement("canvas");
    for (;;) {
      const scale = Math.min(1, limit / longSide);
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      // JPEG has no alpha; transparent PNG areas become white rather than black.
      context.fillStyle = "#fff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of qualities()) {
        const blob = await toBlob(canvas, quality);
        if (blob && blob.size <= MAX_BYTES) {
          return { blob, width: canvas.width, height: canvas.height, mimeType: "image/jpeg" };
        }
      }
      if (limit <= MIN_DIMENSION) return null;
      const next = Math.floor(limit * DOWNSCALE);
      if (next >= limit) return null;
      limit = Math.max(MIN_DIMENSION, next);
    }
  } finally {
    bitmap.close();
  }
}
