import { ClerkProvider, useAuth } from "@clerk/react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { MotionConfig } from "motion/react";
import { type ReactNode, useCallback, useMemo, useRef } from "react";
import { useAuthAttempt } from "./authRetry";
import { GateProvider } from "./gate";
import { tokenWhenReachable } from "./sessionToken";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);

/**
 * Convex auth from the Clerk session token. The token already carries aud "convex"
 * (Clerk's Convex integration), so it asks for no JWT template.
 */
function useConvexAuthFromClerk() {
  const { isLoaded, isSignedIn, getToken, sessionId } = useAuth();
  const attempt = useAuthAttempt();
  // Which fetcher Convex listens to now: an earlier one stops asking Clerk.
  const fetcher = `${sessionId ?? ""}:${attempt}`;
  const current = useRef(fetcher);
  current.current = fetcher;
  const fetchAccessToken = useCallback(
    ({ forceRefreshToken }: { forceRefreshToken: boolean }) =>
      // Offline, Clerk can't give a token. Null would make Convex report the session as lost and
      // close every open screen, so that waits for the connection instead.
      tokenWhenReachable(() => getToken({ skipCache: forceRefreshToken }), { superseded: () => current.current !== fetcher }),
    // A new function per session, or per Retry, makes Convex fetch a fresh token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, attempt],
  );
  return useMemo(
    () => ({ isLoading: !isLoaded, isAuthenticated: isSignedIn === true, fetchAccessToken }),
    [isLoaded, isSignedIn, fetchAccessToken],
  );
}

type ProvidersProps = { navigate: (href: string, replace: boolean) => void; onAppRoute: () => boolean; children: ReactNode };

export function Providers({ navigate, onAppRoute, children }: ProvidersProps) {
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
          <GateProvider onAppRoute={onAppRoute}>{children}</GateProvider>
        </MotionConfig>
      </ConvexProviderWithAuth>
    </ClerkProvider>
  );
}
