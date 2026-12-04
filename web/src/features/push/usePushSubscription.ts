import { api } from "@convex/_generated/api";
import { useMutation, useQuery } from "convex/react";
import { useCallback, useEffect, useState } from "react";
import { useNotificationPreferences } from "@/data/reads";
import { useViewer } from "@/data/viewer";
import { serviceWorkerRegistration } from "./serviceWorker";

/**
 * - `loading`: still reading the browser and the server
 * - `unavailable`: the server has no VAPID key, so it can't send
 * - `unsupported`: this browser has no Web Push
 * - `install`: Safari on iPhone or iPad outside a Home Screen web app, which can't subscribe
 * - `denied`: the user blocked notifications for the site
 */
export type PushStatus = "loading" | "unavailable" | "unsupported" | "install" | "denied" | "off" | "on";

// Who turned push on in this browser. Sign-out clears it (clearSignedOutState).
const OWNER_KEY = "tidex.push.owner";
const owner = {
  get: () => {
    try {
      return localStorage.getItem(OWNER_KEY);
    } catch {
      return null;
    }
  },
  set: (userId: string | null) => {
    try {
      if (userId === null) localStorage.removeItem(OWNER_KEY);
      else localStorage.setItem(OWNER_KEY, userId);
    } catch {}
  },
};

type Platform = "supported" | "unsupported" | "install";

function platform(): Platform {
  if (typeof window === "undefined") return "unsupported";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const homeScreen = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  if (ios && !homeScreen) return "install";
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window ? "supported" : "unsupported";
}

const keyBytes = (base64url: string) =>
  Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4)), (c) => c.charCodeAt(0));

function subscribedWith(subscription: PushSubscription, publicKey: string) {
  const current = subscription.options.applicationServerKey;
  if (current === null) return false;
  const a = new Uint8Array(current);
  const b = keyBytes(publicKey);
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}

// Shared by every instance of the hook, so two of them never repair the same subscription at once.
let syncing = false;

/** Whether a saved shift would get reminders: the iOS defaults count before a row exists, and a row with no times counts for nothing. */
export const wantsShiftReminders = (prefs: ReturnType<typeof useNotificationPreferences>) =>
  prefs !== undefined && (prefs?.shift_reminders_enabled ?? true) && (prefs?.shift_reminder_minutes_array?.length ?? 1) > 0;

const browserTimeZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
};

/**
 * Web Push for the signed-in user in this browser. On load it keeps the server's row in step
 * with the browser: it saves a subscription the server lost, drops one another account made
 * here, and resubscribes after a VAPID key change. `enable` must run from a click, which
 * Safari requires for the permission prompt.
 */
export function usePushSubscription() {
  const viewer = useViewer();
  const publicKey = useQuery(api.webPush.publicKey, {});
  const mine = useQuery(api.webPush.mine, {});
  const scheduleZone = useQuery(api.scheduleTimeZone.mine, {});
  const save = useMutation(api.webPush.subscribe);
  const forget = useMutation(api.webPush.unsubscribe);
  const setZone = useMutation(api.scheduleTimeZone.setMine);

  const [support] = useState(platform);
  const [browserSubscription, setBrowserSubscription] = useState<PushSubscription | null | undefined>(undefined);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    support === "supported" ? Notification.permission : "default",
  );
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // The user can change the site's permission in the browser's settings and come back.
  useEffect(() => {
    if (support !== "supported") return;
    const recheck = () => {
      if (document.visibilityState === "visible") setPermission(Notification.permission);
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [support]);

  useEffect(() => {
    if (support !== "supported") return;
    let cancelled = false;
    serviceWorkerRegistration()
      ?.then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setBrowserSubscription(subscription);
      })
      .catch(() => {
        if (!cancelled) setBrowserSubscription(null);
      });
    return () => {
      cancelled = true;
    };
  }, [support]);

  const persist = useCallback(
    async (subscription: PushSubscription) => {
      const { keys } = subscription.toJSON();
      await save({
        expected_user_id: viewer.id,
        endpoint: subscription.endpoint,
        p256dh: keys?.p256dh ?? "",
        auth: keys?.auth ?? "",
        user_agent: navigator.userAgent.slice(0, 512),
      });
      owner.set(viewer.id);
    },
    [save, viewer.id],
  );

  // Brings the server row and this browser's subscription back in step after a load. While an
  // admin impersonates, `mine` is the target's, and the browser's subscription is the admin's.
  useEffect(() => {
    if (viewer.is_impersonating || support !== "supported" || busy || syncing || typeof publicKey !== "string") return;
    if (browserSubscription == null || mine === undefined) return;
    const subscription = browserSubscription;
    const saved = mine.some((s) => s.endpoint === subscription.endpoint);
    const ours = saved || owner.get() === viewer.id;
    const granted = Notification.permission === "granted";
    const sameKey = subscribedWith(subscription, publicKey);
    if (saved && granted && sameKey) {
      owner.set(viewer.id);
      return;
    }
    syncing = true;
    void (async () => {
      try {
        if (saved) await forget({ endpoint: subscription.endpoint });
        if (!ours || !granted || !sameKey) {
          // Another account's subscription, a revoked permission, or an old VAPID key.
          await subscription.unsubscribe();
          setBrowserSubscription(null);
          if (!ours || !granted) {
            owner.set(null);
            return;
          }
          const renewed = await (await serviceWorkerRegistration()!).pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: keyBytes(publicKey),
          });
          await persist(renewed);
          setBrowserSubscription(renewed);
        } else {
          // Ours, but the server dropped it.
          await persist(subscription);
        }
      } catch {
        // The next load tries again.
      } finally {
        syncing = false;
      }
    })();
  }, [support, busy, permission, browserSubscription, mine, publicKey, viewer.id, viewer.is_impersonating, persist, forget]);

  const on = browserSubscription != null && mine !== undefined && mine.some((s) => s.endpoint === browserSubscription.endpoint);

  // Reminders are timed in the schedule time zone. iOS sets it from the phone; here the browser's zone stands in.
  useEffect(() => {
    const zone = browserTimeZone();
    if (on && scheduleZone === null && zone !== undefined) {
      setZone({ time_zone: zone, expected_user_id: viewer.id }).catch(() => {});
    }
  }, [on, scheduleZone, setZone, viewer.id]);

  const enable = useCallback(async () => {
    if (support !== "supported" || typeof publicKey !== "string") return;
    setBusy(true);
    setFailed(false);
    try {
      // subscribe() asks for permission itself, inside the click, as Safari requires.
      const registration = await serviceWorkerRegistration()!;
      let subscription = await registration.pushManager.getSubscription();
      if (subscription !== null && !subscribedWith(subscription, publicKey)) {
        await subscription.unsubscribe();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      await persist(subscription);
      setBrowserSubscription(subscription);
    } catch {
      // Blocking or dismissing the prompt is the user's answer, not a failure.
      if (Notification.permission === "granted") setFailed(true);
    } finally {
      setPermission(Notification.permission);
      setBusy(false);
    }
  }, [support, publicKey, persist]);

  const disable = useCallback(async () => {
    if (support !== "supported") return;
    setBusy(true);
    setFailed(false);
    try {
      const subscription = browserSubscription ?? (await (await serviceWorkerRegistration())?.pushManager.getSubscription()) ?? null;
      if (subscription !== null) {
        await forget({ endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      owner.set(null);
      setBrowserSubscription(null);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }, [support, browserSubscription, forget]);

  let status: PushStatus;
  if (publicKey === undefined) status = "loading";
  else if (publicKey === null) status = "unavailable";
  else if (support !== "supported") status = support;
  else if (permission === "denied") status = "denied";
  else if (browserSubscription === undefined || mine === undefined) status = "loading";
  else if (on) status = "on";
  else status = "off";

  // iOS asks for notification permission when something is saved with a reminder. A browser
  // asks only from a click, so the save button calls this, and only while nobody has answered yet.
  const canAsk = !viewer.is_impersonating && status === "off" && permission === "default";
  const askForReminders = useCallback(() => {
    if (canAsk) void enable();
  }, [canAsk, enable]);

  return { status, busy, failed, enable, disable, askForReminders };
}

/**
 * For sign-out: removes this browser's subscription from the server and the browser, so the
 * next person here gets none of this account's notifications. Never throws.
 */
export function useForgetBrowserPush() {
  const forget = useMutation(api.webPush.unsubscribe);
  return useCallback(async () => {
    try {
      const registration = await navigator.serviceWorker?.getRegistration();
      const subscription = await registration?.pushManager?.getSubscription();
      if (!subscription) return;
      // Sign-out must not wait on a server it can't reach. The browser side alone makes the
      // push service answer 410, which deletes the row on the next send.
      await Promise.race([forget({ endpoint: subscription.endpoint }).catch(() => {}), new Promise((done) => setTimeout(done, 3000))]);
      await subscription.unsubscribe();
    } catch {}
  }, [forget]);
}
