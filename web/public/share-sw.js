// Answers the Web Share Target POST (share_target in manifest.webmanifest). It has its own registration,
// scoped to /share-target, because a fetch handler in sw.js would wake that worker for every page load.

self.addEventListener("install", () => self.skipWaiting());

// The shared image waits here for the app; features/share/sharedImage.ts reads it and uses the same names.
const SHARED_CACHE = "tidex-shared-image";
const SHARED_KEY = "/shared-image";

// Keeps the one image another app shared, then sends the browser on to the app's /share screen, which
// needs a signed-in user and so goes through sign-in first when there is none.
async function keepSharedImage(request) {
  try {
    await caches.delete(SHARED_CACHE);
    const file = (await request.formData()).get("image");
    if (file instanceof File && file.type.startsWith("image/")) {
      await (await caches.open(SHARED_CACHE)).put(SHARED_KEY, new Response(file, { headers: { "Content-Type": file.type } }));
    }
  } catch {
    // The screen says there is no image.
  }
  return Response.redirect(new URL("/share", self.location.origin).href, 303);
}

self.addEventListener("fetch", (event) => {
  if (event.request.method === "POST") event.respondWith(keepSharedImage(event.request));
});
