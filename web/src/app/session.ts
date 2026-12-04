import { useClerk } from "@clerk/react";
import { useCallback } from "react";
import { useForgetBrowserPush } from "@/features/push";
import { clearSignedOutState } from "./storage";
import { setThemePreference } from "./theme";

/**
 * Signs out like AppCoordinator.performSignOut: clears device state except the pre-auth
 * onboarding flags, then ends the Clerk session. `everywhere` first revokes the user's
 * sessions on other devices (signOutGlobal). The gate then shows Log in.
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
      clearSignedOutState();
      setThemePreference("system");
      await clerk.signOut();
    },
    [clerk, forgetPush],
  );
}
