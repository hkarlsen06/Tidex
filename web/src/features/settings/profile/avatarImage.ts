// ProfileSettingsView.handleCroppedImage: a square crop, 192 px (2x of the 96 pt avatar), JPEG at 0.8.
export const AVATAR_SIZE = 192;
export const CROP_VIEW = 280;

export type Crop = { zoom: number; x: number; y: number };

/** Scale that makes the image just cover the square viewport at zoom 1. */
export const coverScale = (width: number, height: number) => CROP_VIEW / Math.min(width, height);

/** Keeps the image covering the viewport: x and y are the image centre's offset from the viewport centre. */
export function clampCrop(crop: Crop, width: number, height: number): Crop {
  const scale = coverScale(width, height) * crop.zoom;
  const maxX = Math.max(0, (width * scale - CROP_VIEW) / 2);
  const maxY = Math.max(0, (height * scale - CROP_VIEW) / 2);
  return { zoom: crop.zoom, x: Math.min(maxX, Math.max(-maxX, crop.x)), y: Math.min(maxY, Math.max(-maxY, crop.y)) };
}

/** Draws the crop onto `canvas` (any size, square) the way the viewport shows it. */
export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: Crop) {
  const size = canvas.width;
  const ratio = size / CROP_VIEW;
  const scale = coverScale(image.width, image.height) * crop.zoom * ratio;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, size, size);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    size / 2 + crop.x * ratio - (image.width * scale) / 2,
    size / 2 + crop.y * ratio - (image.height * scale) / 2,
    image.width * scale,
    image.height * scale,
  );
}

export async function encodeAvatar(image: ImageBitmap, crop: Crop): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = AVATAR_SIZE;
  drawCrop(canvas, image, crop);
  return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
}
