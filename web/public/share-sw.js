// Answers the Web Share Target POST (share_target in manifest.webmanifest). It has its own registration,
// scoped to /share-target, because a fetch handler in sw.js would wake that worker for every page load.

self.addEventListener("install", () => self.skipWaiting());

// The shared image waits here for the app; features/share/sharedImage.ts reads it and uses the same names.
const SHARED_CACHE = "tidex-shared-image";
const SHARED_PREFIX = "/shared-image/";

// Keeps the image another app shared under a new id, then sends the browser on to the app's /share screen
// with that id. The screen needs a signed-in user and so goes through sign-in first when there is none.
async function keepSharedImage(request) {
  const id = crypto.randomUUID();
  try {
    const file = (await request.formData()).get("image");
    if (file instanceof File && file.type.startsWith("image/")) {
      const headers = { "Content-Type": file.type, "X-Shared-At": String(Date.now()) };
      await (await caches.open(SHARED_CACHE)).put(SHARED_PREFIX + id, new Response(file, { headers }));
    }
  } catch {
    // The screen says there is no image.
  }
  return Response.redirect(new URL(`/share?id=${id}`, self.location.origin).href, 303);
}

self.addEventListener("fetch", (event) => {
  if (event.request.method === "POST") event.respondWith(keepSharedImage(event.request));
});
