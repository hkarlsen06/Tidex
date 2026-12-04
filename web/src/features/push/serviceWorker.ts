// public/sw.js shows Web Push notifications. A click on one focuses an open tab and posts
// the route here, so the tab navigates without a reload.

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
    const data = event.data as { type?: unknown; url?: unknown } | null;
    if (data?.type !== "tidex:navigate" || typeof data.url !== "string") return;
    if (data.url.startsWith("/") && !data.url.startsWith("//")) navigate(data.url);
  });
  serviceWorkerRegistration()?.catch((error: unknown) => console.warn("Service worker registration failed", error));
}
