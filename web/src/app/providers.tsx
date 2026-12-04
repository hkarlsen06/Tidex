import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { MotionConfig } from "motion/react";
import { type ReactNode, useCallback, useMemo } from "react";
import { useAuthAttempt } from "./authRetry";
import { GateProvider } from "./gate";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);

/**
 * Convex auth from the Clerk session token. The token already carries aud "convex"
 * (Clerk's Convex integration), so it asks for no JWT template.
 */
function useConvexAuthFromClerk() {
  const { isLoaded, isSignedIn, getToken, sessionId } = useAuth();
  const attempt = useAuthAttempt();
  const fetchAccessToken = useCallback(
    async ({ forceRefreshToken }: { forceRefreshToken: boolean }) => {
      try {
        return await getToken({ skipCache: forceRefreshToken });
      } catch {
        return null;
      }
    },
    // A new function per session, or per Retry, makes Convex fetch a fresh token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, attempt],
  );
  return useMemo(
    () => ({ isLoading: !isLoaded, isAuthenticated: isSignedIn === true, fetchAccessToken }),
    [isLoaded, isSignedIn, fetchAccessToken],
  );
}

export function Providers({ navigate, children }: { navigate: (href: string, replace: boolean) => void; children: ReactNode }) {
  return (
    <ClerkProvider
      publishableKey={import.meta.env.VITE_CLERK_PUBLISHABLE_KEY}
      routerPush={(to) => navigate(to, false)}
      routerReplace={(to) => navigate(to, true)}
      signInUrl="/sign-in"
      signUpUrl="/sign-up"
      afterSignOutUrl="/sign-in"
      prefetchUI={false}
    >
      <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromClerk}>
        <MotionConfig reducedMotion="user">
          <GateProvider>{children}</GateProvider>
        </MotionConfig>
      </ConvexProviderWithAuth>
    </ClerkProvider>
  );
}
