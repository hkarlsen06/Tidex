/** Waits between tries while Clerk can't be reached. Clerk spends about 15 seconds on a try of its own. */
const RETRY_MS = [1000, 2000, 5000, 10_000];

/**
 * Whether a failed token fetch is Clerk's answer that the session is over: it refused the request.
 * No connection, a timeout or a server error says nothing about the session.
 */
export function refusedByClerk(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" && status >= 400 && status < 500 && status !== 408 && status !== 429;
}

/** Resolves when the browser comes back online, or after the try's wait. */
export function nextTry(attempt: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", done);
      resolve();
    };
    const timer = window.setTimeout(done, RETRY_MS[Math.min(attempt, RETRY_MS.length - 1)]);
    window.addEventListener("online", done);
  });
}

/**
 * The session token for Convex, which signs the app out of its screens when it gets null. So null
 * comes back only when Clerk says there is no session. While Clerk can't be reached this keeps
 * asking: the signed-in app stays on screen with what is typed in it, and gets its token when the
 * connection returns. `superseded` ends the asking for a fetcher Convex no longer listens to.
 */
export async function tokenWhenReachable(
  fetchToken: () => Promise<string | null>,
  { superseded, wait = nextTry }: { superseded: () => boolean; wait?: (attempt: number) => Promise<void> },
): Promise<string | null> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetchToken();
    } catch (error) {
      if (refusedByClerk(error) || superseded()) return null;
      await wait(attempt);
      if (superseded()) return null;
    }
  }
}
