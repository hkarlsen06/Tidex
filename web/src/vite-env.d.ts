/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CONVEX_URL: string;
  /** The deployment's HTTP actions host: calendar feeds and /mcp. */
  readonly VITE_CONVEX_SITE_URL: string;
  readonly VITE_CLERK_PUBLISHABLE_KEY: string;
}
