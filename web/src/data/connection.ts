import { useConvexConnectionState } from "convex/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { writeActivity } from "./writes";

const subscribeOnline = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/** True while the browser has no network. Screens that need the server read this for their offline-limited state. */
export function useOffline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => !navigator.onLine);
}

/**
 * What the shell's sync pill shows, the web's version of iOS SyncStatusManager:
 * - `offline`: the browser has no network
 * - `reconnecting`: the network is up but the Convex socket is not
 * - `syncing`: writes are on their way to the server
 * - `synced`: nothing to show
 */
export type SyncState = "synced" | "syncing" | "reconnecting" | "offline";

/** Pending writes and short socket drops are common and heal themselves, so the pill waits before it appears. */
const SYNCING_AFTER_MS = 600;
const RECONNECTING_AFTER_MS = 2500;

/** True once `active` has held for `ms`, so brief states never flash. Changing `restartKey` starts the wait again. */
export function useAfter(active: boolean, ms: number, restartKey?: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) {
      setShown(false);
      return;
    }
    const timer = setTimeout(() => setShown(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms, restartKey]);
  return active && shown;
}

/** How many writes this tab has made that the server has not answered. */
export const useQueuedWrites = () => useSyncExternalStore(writeActivity.subscribe, writeActivity.get);

export function useSyncState(): SyncState {
  const offline = useOffline();
  const connection = useConvexConnectionState();
  const queued = useQueuedWrites();
  const socketDown = connection.hasEverConnected && !connection.isWebSocketConnected;
  const reconnecting = useAfter(!offline && socketDown, RECONNECTING_AFTER_MS);
  const syncing = useAfter(!offline && !socketDown && (queued > 0 || connection.inflightMutations > 0), SYNCING_AFTER_MS);
  if (offline) return "offline";
  if (reconnecting) return "reconnecting";
  if (syncing) return "syncing";
  return "synced";
}

/** Asks Convex to reconnect now. It does so on the window's `online` event, which a Retry can raise itself. */
export const retryConnection = () => window.dispatchEvent(new Event("online"));
