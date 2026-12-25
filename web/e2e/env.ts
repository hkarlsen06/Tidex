import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

/** The owner's secrets folder, outside the repo. */
export const SECRETS_DIR = `${homedir()}/Documents/Privat/Utviklernøkler/Secrets/Tidex`;
const SECRETS = `${SECRETS_DIR}/clerk-dev.env`;

export const SUPERADMIN_CLERK_ID = process.env.E2E_SUPERADMIN_CLERK_ID ?? "user_3KxjwECIchQJibGNM074P22RnQx";

function readEnvFile(file: string): Record<string, string> {
  const entries = readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]);
  return Object.fromEntries(entries);
}

const dev = readEnvFile(fileURLToPath(new URL("../.env.development", import.meta.url)));

/** A port nothing listens on. */
export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

/** E2E_SHARED_BACKEND=1 runs against the shared dev Convex; otherwise each run gets a throwaway local one. */
export const SHARED_BACKEND = process.env.E2E_SHARED_BACKEND === "1";
export const DEV_CONVEX_URL = dev.VITE_CONVEX_URL;

// Picked once in the test runner; the workers and e2e/backend.ts inherit them through the env.
process.env.E2E_BACKEND_PORT ??= String(await freePort());
process.env.E2E_BACKEND_SITE_PORT ??= String(await freePort());
export const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT);
export const BACKEND_SITE_PORT = Number(process.env.E2E_BACKEND_SITE_PORT);

export const CONVEX_URL = SHARED_BACKEND ? dev.VITE_CONVEX_URL : `http://127.0.0.1:${BACKEND_PORT}`;
export const CONVEX_SITE_URL = SHARED_BACKEND ? dev.VITE_CONVEX_SITE_URL : `http://127.0.0.1:${BACKEND_SITE_PORT}`;
export const CLERK_PUBLISHABLE_KEY = dev.VITE_CLERK_PUBLISHABLE_KEY;

/** The dev Clerk instance's secret key, from the env or the local secrets file. */
export function clerkSecretKey(): string {
  if (process.env.CLERK_SECRET_KEY) return process.env.CLERK_SECRET_KEY;
  let key: string | undefined;
  try {
    key = readEnvFile(SECRETS).CLERK_SECRET_KEY;
  } catch {}
  if (!key?.startsWith("sk_test_")) throw new Error(`No dev CLERK_SECRET_KEY (sk_test_…) in the env or ${SECRETS}`);
  return key;
}
