// Shows Web Push notifications and opens the app on a click. The server sends
// { title, body, tag, url, id? } (backend/convex/lib/webPush.ts). There is no fetch handler,
// so the worker never touches page loads.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Ids of the reminders this browser has shown. The server sends a reminder again when it lost
// track of a send the push service had taken. Every push must show a notification, or Safari
// drops the subscription and Chrome shows its own notice, so a copy replaces the first under
// the same tag without sound or vibration. A reminder lives 15 minutes, so a day is plenty.
const SHOWN_CACHE = "tidex-shown-reminders";
const SHOWN_FOR_MS = 24 * 60 * 60 * 1000;
let shownQueue = Promise.resolve(true);

/** Records the id and says whether it is new. One at a time, so two copies can't both pass. */
function firstShowing(id) {
  const check = shownQueue.then(async () => {
    const cache = await caches.open(SHOWN_CACHE);
    const now = Date.now();
    for (const request of await cache.keys()) {
      const shownAt = Number(await (await cache.match(request))?.text());
      if (Number.isNaN(shownAt) || now - shownAt >= SHOWN_FOR_MS) await cache.delete(request);
    }
    const key = `/shown-reminders/${encodeURIComponent(id)}`;
    if ((await cache.match(key)) !== undefined) return false;
    await cache.put(key, new Response(String(now)));
    return true;
  });
  // Without storage, every copy shows.
  shownQueue = check.catch(() => true);
  return shownQueue;
}

/** Only paths in this app; anything else opens the home screen. */
function appPath(value) {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return "/";
  const url = new URL(value, self.location.origin);
  return url.origin === self.location.origin ? url.pathname + url.search + url.hash : "/";
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const title = typeof message.title === "string" && message.title !== "" ? message.title : "Tidex";
  const options = {
    body: typeof message.body === "string" ? message.body : "",
    icon: "/icons/icon-192.png",
    data: { url: appPath(message.url) },
  };
  if (typeof message.tag === "string" && message.tag !== "") options.tag = message.tag;
  const id = typeof message.id === "string" && message.id !== "" ? message.id : null;
  event.waitUntil(
    (async () => {
      if (id !== null && !(await firstShowing(id))) {
        options.silent = true;
        options.renotify = false;
      }
      await self.registration.showNotification(title, options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = appPath(event.notification.data && event.notification.data.url);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (open === undefined) {
        await self.clients.openWindow(path);
        return;
      }
      await open.focus().catch(() => {});
      // The app routes the message itself, so the tab keeps its state. See features/push/serviceWorker.ts.
      open.postMessage({ type: "tidex:navigate", url: path });
    })(),
  );
});
