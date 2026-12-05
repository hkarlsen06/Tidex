// Shows Web Push notifications and opens the app on a click. The server sends
// { title, body, tag, url, id?, type?, message_id?, badge?, icon?, shift_ids? } (backend/convex/lib/webPush.ts).
// There is no fetch handler, so the worker never touches page loads.
//
// Every push must end in a notification, with one exception. Safari (WebKit) revokes the
// subscription of a site whose pushes show nothing, even while one of its windows is focused.
// Chrome shows its own "updated in the background" notice instead, and Firefox spends a quota,
// but both let a push pass unshown while a window of the site is focused and visible.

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

const LABELS_CACHE = "tidex-notification-labels";
const MARK_READ_KEY = "/labels/mark-read";

const webkit = /Safari\//.test(self.navigator.userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Android/.test(self.navigator.userAgent);

// Pushes the open app answers itself, as AppDelegate does in the foreground: chat pushes become
// a toast or nothing, and shared-shift pushes are noticed from the live friend list.
const handledByOpenApp = (type) => type.startsWith("thread_") || type === "shifts_screenshotted" || type === "share_started" || type.startsWith("shared_shift_");

/** This app's windows. */
async function appWindows() {
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  return windows.filter((client) => new URL(client.url).origin === self.location.origin);
}

// How long a push waits for the app in front to take it before the worker shows it.
const PUSH_ANSWER_MS = 1000;
// A click may open a window only for a short while after it (about a second in Firefox), so
// Mark as read waits much less before it opens the chat instead.
const MARK_READ_ANSWER_MS = 300;

/**
 * Posts `message` to each window and says whether one of them answered within `ms` that it took
 * it. Only the signed-in app answers (features/push/host.tsx), so a sign-in page, a tab still
 * loading, an impersonating admin's tab or a tab of an older build leaves the work to the worker.
 * A busy tab that gets the message after `deadline` leaves it alone, so it isn't done twice.
 */
async function takenBy(windows, message, ms) {
  if (windows.length === 0) return false;
  const channels = windows.map(() => new MessageChannel());
  const taken = await new Promise((resolve) => {
    setTimeout(resolve, ms, false);
    const deadline = Date.now() + ms;
    windows.forEach((client, i) => {
      channels[i].port1.onmessage = () => resolve(true);
      client.postMessage({ ...message, deadline }, [channels[i].port2]);
    });
  });
  for (const channel of channels) channel.port1.close();
  return taken;
}

async function setBadge(count) {
  try {
    if (count > 0) await self.navigator.setAppBadge(count);
    else await self.navigator.clearAppBadge();
  } catch {
    // No Badging API here, or the app isn't installed.
  }
}

async function markReadLabel() {
  const answer = await (await caches.open(LABELS_CACHE)).match(MARK_READ_KEY);
  return answer ? answer.text() : null;
}

self.addEventListener("message", (event) => {
  const data = event.data;
  // The worker can't translate, so the app hands it the label in the user's language.
  if (data && data.type === "tidex:labels" && typeof data.markRead === "string") {
    event.waitUntil(caches.open(LABELS_CACHE).then((cache) => cache.put(MARK_READ_KEY, new Response(data.markRead))));
  }
});

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = {};
  }
  const text = (value) => (typeof value === "string" && value !== "" ? value : null);
  const title = text(message.title) ?? "Tidex";
  const url = appPath(message.url);
  const type = text(message.type) ?? "";
  const options = {
    body: typeof message.body === "string" ? message.body : "",
    // A chat message carries the sender's photo. Safari shows the site icon whatever this says.
    icon: text(message.icon)?.startsWith("https://") ? message.icon : "/icons/icon-192.png",
    data: { url, type, messageId: text(message.message_id) },
  };
  if (text(message.tag) !== null) options.tag = message.tag;
  const id = text(message.id);
  const shiftIds = Array.isArray(message.shift_ids) ? message.shift_ids.filter((shiftId) => text(shiftId) !== null) : [];
  event.waitUntil(
    (async () => {
      if (typeof message.badge === "number") await setBadge(message.badge);
      if (id !== null && !(await firstShowing(id))) {
        options.silent = true;
        options.renotify = false;
      }
      const watching = handledByOpenApp(type) ? (await appWindows()).filter((client) => client.focused && client.visibilityState === "visible") : [];
      const offer = { type: "tidex:offerPush", message: { type, title, body: options.body, tag: message.tag, url, messageId: options.data.messageId, shiftIds } };
      if (await takenBy(watching, offer, PUSH_ANSWER_MS)) {
        // The app has it. Safari still needs the notification, so it appears quietly and the app closes it.
        if (!webkit) return;
        options.silent = true;
        options.renotify = false;
      } else if (type === "thread_message" && options.data.messageId !== null) {
        const label = await markReadLabel().catch(() => null);
        if (label !== null) options.actions = [{ action: "mark_read", title: label }];
      }
      await self.registration.showNotification(title, options);
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  const { url, type, messageId } = event.notification.data || {};
  event.notification.close();
  const path = appPath(url);
  event.waitUntil(
    (async () => {
      const windows = await appWindows();
      // Marking as read needs the signed-in app. When no tab takes it, the click opens the chat, which marks it read.
      if (event.action === "mark_read" && type === "thread_message" && messageId) {
        const markRead = { type: "tidex:markRead", threadId: path.split("/").pop(), messageId };
        if (await takenBy(windows, markRead, MARK_READ_ANSWER_MS)) return;
      }
      const open = windows[0];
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
