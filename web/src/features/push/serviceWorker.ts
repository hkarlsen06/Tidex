import { t } from "@/i18n";

// public/sw.js shows Web Push notifications. A click on one focuses an open tab and posts
// the route here, so the tab navigates without a reload. While the user looks at the app the
// worker posts chat and share pushes here instead of showing them.

/** A push the worker handed to the visible app. `type` is the iOS notification type. */
export type ForegroundPush = { type: string; title: string; body: string; tag?: string; url: string; messageId: string | null };
export type WorkerMessage = { type: "push"; push: ForegroundPush } | { type: "markRead"; threadId: string; messageId: string };

const listeners = new Set<(message: WorkerMessage) => void>();

/** Listens for what the worker posts to the app. */
export function onWorkerMessage(listener: (message: WorkerMessage) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Closes delivered notifications whose route `matches`, as iOS clears a chat's or calendar's when it opens. */
export async function closeNotifications(matches: (url: string, notification: Notification) => boolean) {
  try {
    const registration = await serviceWorkerRegistration()?.then(() => navigator.serviceWorker.ready);
    for (const notification of (await registration?.getNotifications()) ?? []) {
      const url = (notification.data as { url?: unknown } | null)?.url;
      if (typeof url === "string" && matches(url, notification)) notification.close();
    }
  } catch {}
}

// Safari shows a push that the app handled, quietly, because it must show something. The app closes it.
const CLOSE_QUIET_AFTER_MS = 2000;

let registration: Promise<ServiceWorkerRegistration> | null = null;

/** The worker's registration, registering it on first use. Null where the browser has no service workers. */
export function serviceWorkerRegistration(): Promise<ServiceWorkerRegistration> | null {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  registration ??= navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return registration;
}

/** Registers the worker and routes notification clicks. Call once at startup. */
export function startServiceWorker(navigate: (href: string) => void) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: unknown; url?: unknown; message?: ForegroundPush; threadId?: unknown; messageId?: unknown } | null;
    if (data?.type === "tidex:navigate" && typeof data.url === "string") {
      if (data.url.startsWith("/") && !data.url.startsWith("//")) navigate(data.url);
    } else if (data?.type === "tidex:push" && data.message) {
      for (const listener of listeners) listener({ type: "push", push: data.message });
      const { tag } = data.message;
      if (tag) setTimeout(() => void closeNotifications((_, notification) => notification.tag === tag), CLOSE_QUIET_AFTER_MS);
    } else if (data?.type === "tidex:markRead" && typeof data.threadId === "string" && typeof data.messageId === "string") {
      for (const listener of listeners) listener({ type: "markRead", threadId: data.threadId, messageId: data.messageId });
    }
  });
  serviceWorkerRegistration()
    ?.then(() => navigator.serviceWorker.ready)
    // The worker can't translate its notification button.
    .then((ready) => ready.active?.postMessage({ type: "tidex:labels", markRead: t("notifications.chat.action.mark_read") }))
    .catch((error: unknown) => console.warn("Service worker registration failed", error));
}
