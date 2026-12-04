import { useSyncExternalStore } from "react";

/** Whether the browser is offline: server actions wait, as ManageFriendsViewModel's do on iOS. */
export function useOffline() {
  return useSyncExternalStore(
    (onChange) => {
      window.addEventListener("online", onChange);
      window.addEventListener("offline", onChange);
      return () => {
        window.removeEventListener("online", onChange);
        window.removeEventListener("offline", onChange);
      };
    },
    () => !navigator.onLine,
  );
}
