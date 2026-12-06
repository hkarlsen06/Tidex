import { useAuth, useClerk } from "@clerk/react";
import { useCallback, useLayoutEffect } from "react";
import { endBrowserPush, useForgetBrowserPush } from "@/features/push/usePushSubscription";
import { settleSharedImages } from "@/features/share/sharedImage";
import { clearSignedOutState, signedInUser } from "./storage";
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
 * Clears the device state except the pre-auth onboarding flags, like
 * AppCoordinator.clearAllCachedData, once Clerk no longer has the user this browser's state
 * belongs to. That covers every way a session ends (Log out, Log out everywhere from another
 * device, expiry, a deleted account), including one that ended while no tab was open. A
 * layout effect, so it runs before the screens of the same render save their own state, such
 * as a pending invite. The app can't ask the server to drop the last account's push subscription
 * without that account's session, so the browser drops it, and the notifications it showed, while
 * signed out and before the next account can turn push on.
 */
export function useSessionEndCleanup() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  useLayoutEffect(() => {
    if (!isLoaded) return;
    const current = isSignedIn ? userId : null;
    const owner = signedInUser.get();
    const changed = owner !== null && owner !== current;
    if (changed) {
      clearSignedOutState();
      setThemePreference("system");
    }
    if (changed || current === null) void endBrowserPush();
    if (current !== null) signedInUser.set(current);
    void settleSharedImages(current);
  }, [isLoaded, isSignedIn, userId]);
}
