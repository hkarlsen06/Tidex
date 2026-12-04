// The image another app shared to Tidex (Web Share Target). public/share-sw.js answers the share's POST
// by storing the file here, so it outlives a sign-in and a reload until it is sent or dismissed.
// The cache name and key must match public/share-sw.js.

const CACHE = "tidex-shared-image";
const KEY = "/shared-image";

/** Registers public/share-sw.js for the share's POST. Call once at startup. */
export function startShareWorker() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register("/share-sw.js", { scope: "/share-target" })
    .catch((error: unknown) => console.warn("Share worker registration failed", error));
}

/** The shared file, or null when nothing was shared or the browser has no Cache API. */
export async function readSharedImage(): Promise<Blob | null> {
  try {
    const stored = await (await caches.open(CACHE)).match(KEY);
    return stored ? await stored.blob() : null;
  } catch {
    return null;
  }
}

export async function discardSharedImage() {
  try {
    await caches.delete(CACHE);
  } catch {}
}
