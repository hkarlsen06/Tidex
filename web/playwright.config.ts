import { defineConfig, devices, type PlaywrightTestOptions, type PlaywrightWorkerOptions, type Project } from "@playwright/test";
import { CONVEX_SITE_URL, CONVEX_URL, freePort, SHARED_BACKEND } from "./e2e/env";
import type { AuthMode } from "./e2e/fixtures";

// Picked once in the runner; workers inherit it through the env.
process.env.E2E_PORT ??= String(await freePort());
const port = Number(process.env.E2E_PORT);
const baseURL = `http://localhost:${port}`;
const desktop = devices["Desktop Chrome"];

const widths = [
  { name: "phone", use: { ...desktop, viewport: { width: 360, height: 780 }, hasTouch: true } },
  { name: "tablet", use: { ...desktop, viewport: { width: 820, height: 1180 }, hasTouch: true } },
  { name: "desktop", use: { ...desktop, viewport: { width: 1440, height: 900 } } },
];

/**
 * On the throwaway backend, tests sign in with e2e tokens, except those tagged @clerk, which
 * cover Clerk itself and run in the -clerk projects, each a worker at a time for the dev
 * instance's rate limits. Those come first, so their one-at-a-time runs start with the rest
 * instead of after them. The shared dev backend knows only Clerk.
 */
const projects: Project<PlaywrightTestOptions & { auth: AuthMode }, PlaywrightWorkerOptions>[] = SHARED_BACKEND
  ? widths
  : [
      ...widths.map((w) => ({ ...w, name: `${w.name}-clerk`, grep: /@clerk/, workers: 1 })),
      ...widths.map((w) => ({ ...w, grepInvert: /@clerk/, use: { ...w.use, auth: "fake" as const } })),
    ];

export default defineConfig<{ auth: AuthMode }>({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  // On the shared backend every test signs in through dev Clerk, which rate-limits. On the throwaway
  // backend, 8 workers finish soonest on an idle 12-core Mac, but agents share this one with Xcode
  // builds and simulators, and each worker is a Chrome of its own. E2E_WORKERS raises it for one run.
  workers: SHARED_BACKEND ? 2 : Number(process.env.E2E_WORKERS ?? 4),
  // A test that fails once and then passes shows as flaky in the summary instead of failing the run.
  retries: 1,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global.setup.ts",
  globalTeardown: "./e2e/global.teardown.ts",
  use: { baseURL, locale: "en-US", colorScheme: "light", trace: "retain-on-failure" },
  projects,
  webServer: [
    ...(SHARED_BACKEND
      ? []
      : [
          {
            command: "bun e2e/backend.ts",
            url: `${CONVEX_URL}/version`,
            timeout: 300_000,
            gracefulShutdown: { signal: "SIGTERM" as const, timeout: 15_000 },
            stdout: "pipe" as const,
          },
        ]),
    // A development-mode build served by `vite preview`, so pages load under the production CSP. Each run
    // builds into its own folder, so runs side by side in one checkout don't overwrite each other's pages.
    {
      command: `bun run i18n && bunx vite build --mode development --outDir .e2e/dist-${port} --emptyOutDir --bypass-lock && bunx vite preview --mode development --outDir .e2e/dist-${port} --host localhost --port ${port} --strictPort --bypass-lock`,
      url: baseURL,
      timeout: 120_000,
      stdout: "ignore",
      env: { VITE_CONVEX_URL: CONVEX_URL, VITE_CONVEX_SITE_URL: CONVEX_SITE_URL, E2E_AUTH: SHARED_BACKEND ? "0" : "1" },
    },
  ],
});
