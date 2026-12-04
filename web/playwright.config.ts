import { createServer } from "node:net";
import { defineConfig, devices } from "@playwright/test";

/** A port nothing listens on, picked once in the runner; workers inherit it through the env. */
async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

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
  use: { baseURL, locale: "en-US", colorScheme: "light", trace: "retain-on-failure" },
  projects: [
    { name: "phone", use: { ...desktop, viewport: { width: 360, height: 780 }, hasTouch: true } },
    { name: "tablet", use: { ...desktop, viewport: { width: 820, height: 1180 }, hasTouch: true } },
    { name: "desktop", use: { ...desktop, viewport: { width: 1440, height: 900 } } },
  ],
  // A development-mode build served by `vite preview`, so pages load under the production CSP.
  webServer: {
    command: `bun run i18n && bunx vite build --mode development --outDir .e2e/dist --emptyOutDir && bunx vite preview --mode development --outDir .e2e/dist --host localhost --port ${port} --strictPort`,
    url: baseURL,
    timeout: 120_000,
    stdout: "ignore",
  },
});
