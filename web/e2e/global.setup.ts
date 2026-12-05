import { clerkSetup } from "@clerk/testing/playwright";
import { BACKEND_PORT, CLERK_PUBLISHABLE_KEY, CONVEX_URL, clerkSecretKey, DEV_CONVEX_URL, SHARED_BACKEND } from "./env";

export default async function globalSetup() {
  // Without E2E_SHARED_BACKEND=1 tests skip all cleanup, so they may only reach the throwaway backend.
  if (!SHARED_BACKEND && (CONVEX_URL !== `http://127.0.0.1:${BACKEND_PORT}` || CONVEX_URL === DEV_CONVEX_URL)) {
    throw new Error(`Refusing to run against ${CONVEX_URL}: without E2E_SHARED_BACKEND=1 only the throwaway backend is allowed.`);
  }
  const version = await fetch(`${CONVEX_URL}/version`, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!version?.ok) {
    const hint = SHARED_BACKEND ? " Start the local dev Convex backend, then run bun run e2e again." : "";
    throw new Error(`The Convex backend is not answering at ${CONVEX_URL}/version.${hint}`);
  }
  process.env.CLERK_SECRET_KEY = clerkSecretKey();
  process.env.CLERK_PUBLISHABLE_KEY = CLERK_PUBLISHABLE_KEY;
  // Fetches a testing token, so Clerk's bot protection lets the browser through.
  await clerkSetup({ publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: process.env.CLERK_SECRET_KEY });
}
