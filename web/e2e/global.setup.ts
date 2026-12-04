import { clerkSetup } from "@clerk/testing/playwright";
import { CLERK_PUBLISHABLE_KEY, CONVEX_URL, clerkSecretKey } from "./env";

export default async function globalSetup() {
  const version = await fetch(`${CONVEX_URL}/version`, { signal: AbortSignal.timeout(5_000) }).catch(() => null);
  if (!version?.ok) {
    throw new Error(
      `The dev Convex backend is not answering at ${CONVEX_URL}/version. Start the local Convex backend, then run bun run e2e again.`,
    );
  }
  process.env.CLERK_SECRET_KEY = clerkSecretKey();
  process.env.CLERK_PUBLISHABLE_KEY = CLERK_PUBLISHABLE_KEY;
  // Fetches a testing token, so Clerk's bot protection lets the browser through.
  await clerkSetup({ publishableKey: CLERK_PUBLISHABLE_KEY, secretKey: process.env.CLERK_SECRET_KEY });
}
