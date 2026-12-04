/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CONVEX_URL: string;
  /** The deployment's HTTP actions host, where calendar feeds are served. */
  readonly VITE_CONVEX_SITE_URL: string;
  readonly VITE_CLERK_PUBLISHABLE_KEY: string;
}
