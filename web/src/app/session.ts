import { useAuth, useClerk } from "@clerk/react";
import { useCallback, useEffect, useRef } from "react";
import { unsubscribeBrowser, useForgetBrowserPush } from "@/features/push";
import { clearSignedOutState } from "./storage";
import { setThemePreference } from "./theme";

/**
 * Signs out like AppCoordinator.performSignOut: ends the push subscription server-side while
 * the session can still call, then ends the Clerk session. `everywhere` first revokes the
 * user's sessions on other devices (signOutGlobal). useSessionEndCleanup clears the device
 * state, and the gate then shows Log in.
 */
export function useSignOut() {
  const clerk = useClerk();
  const forgetPush = useForgetBrowserPush();
  return useCallback(
    async ({ everywhere = false }: { everywhere?: boolean } = {}) => {
      if (everywhere && clerk.user) {
        const sessions = await clerk.user.getSessions();
        await Promise.all(sessions.filter((s) => s.id !== clerk.session?.id).map((s) => s.revoke()));
      }
      // iOS unregisters its push token on sign-out too.
      await forgetPush();
      await clerk.signOut();
    },
    [clerk, forgetPush],
  );
}

/**
 * Whenever Clerk goes from signed in to signed out, however it happens (Log out, Log out
 * everywhere from another device, expiry, a deleted account), clears the device state except
 * the pre-auth onboarding flags, like AppCoordinator.clearAllCachedData. The server can no
 * longer be asked to drop this browser's push subscription, so the browser drops it. Any
 * subscription found while signed out is dropped too: a tab that was closed when its session
 * ended never saw the change.
 */
export function useSessionEndCleanup() {
  const { isLoaded, isSignedIn } = useAuth();
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (!isLoaded) return;
    if (isSignedIn) {
      wasSignedIn.current = true;
      return;
    }
    void unsubscribeBrowser();
    if (!wasSignedIn.current) return;
    wasSignedIn.current = false;
    clearSignedOutState();
    setThemePreference("system");
  }, [isLoaded, isSignedIn]);
}
