// Shows Web Push notifications and opens the app on a click. The server sends
// { title, body, tag, url } (backend/convex/lib/webPush.ts). There is no fetch handler,
// so the worker never touches page loads.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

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
  event.waitUntil(self.registration.showNotification(title, options));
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
