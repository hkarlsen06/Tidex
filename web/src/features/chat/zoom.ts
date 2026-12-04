export type Zoom = { scale: number; x: number; y: number };
export type Size = { width: number; height: number };

export const NO_ZOOM: Zoom = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2;
/** FriendsChatZoomableImageView's minimumZoomSnapThreshold: a pinch that ends at or below this snaps back to 1x. */
export const SNAP_BACK_SCALE = 1.06;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** The size an image of `natural` size is drawn at inside `box` with object-fit: contain; `box` until it has loaded. */
export function containedSize(natural: Size, box: Size): Size {
  if (!natural.width || !natural.height) return box;
  const fit = Math.min(box.width / natural.width, box.height / natural.height);
  return { width: natural.width * fit, height: natural.height * fit };
}

/**
 * Pans like UIScrollView with the image centred: an axis where the scaled image fits the view stays
 * centred, and a larger one stops where the image's edge meets the view's. `image` is its size at 1x.
 */
export function clampZoom(zoom: Zoom, view: Size, image: Size): Zoom {
  const scale = clamp(zoom.scale, 1, MAX_SCALE);
  if (scale === 1) return NO_ZOOM;
  const maxX = Math.max(0, (scale * image.width - view.width) / 2);
  const maxY = Math.max(0, (scale * image.height - view.height) / 2);
  return { scale, x: clamp(zoom.x, -maxX, maxX), y: clamp(zoom.y, -maxY, maxY) };
}

/** Multiplies the scale by `factor` while the point under (px, py), relative to the view centre, stays put. */
export function zoomAt(zoom: Zoom, factor: number, px: number, py: number): Zoom {
  const scale = clamp(zoom.scale * factor, 1, MAX_SCALE);
  const ratio = scale / zoom.scale;
  return { scale, x: px - (px - zoom.x) * ratio, y: py - (py - zoom.y) * ratio };
}
