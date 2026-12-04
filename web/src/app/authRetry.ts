import { useSyncExternalStore } from "react";

// Bumped by Retry on the session screens. Convex gets a new token fetcher, so it asks Clerk
// for a fresh token, and the gate restarts its loading timer.
let attempt = 0;
const listeners = new Set<() => void>();

export const authRetry = {
  bump() {
    attempt += 1;
    for (const listener of listeners) listener();
  },
};

export function useAuthAttempt() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => attempt,
  );
}
