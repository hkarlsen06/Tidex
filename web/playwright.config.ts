import { defineConfig, devices } from "@playwright/test";
import { CONVEX_SITE_URL, CONVEX_URL, freePort, SHARED_BACKEND } from "./e2e/env";

// Picked once in the runner; workers inherit it through the env.
process.env.E2E_PORT ??= String(await freePort());
const port = Number(process.env.E2E_PORT);
const baseURL = `http://localhost:${port}`;
const desktop = devices["Desktop Chrome"];

export default defineConfig({
  testDir: "e2e",
  outputDir: "test-results",
  fullyParallel: true,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global.setup.ts",
  globalTeardown: "./e2e/global.teardown.ts",
  use: { baseURL, locale: "en-US", colorScheme: "light", trace: "retain-on-failure" },
  projects: [
    { name: "phone", use: { ...desktop, viewport: { width: 360, height: 780 }, hasTouch: true } },
    { name: "tablet", use: { ...desktop, viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "desktop", use: { ...desktop, viewport: { width: 1440, height: 900 } } },
  ],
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
      env: { VITE_CONVEX_URL: CONVEX_URL, VITE_CONVEX_SITE_URL: CONVEX_SITE_URL },
    },
  ],
});
