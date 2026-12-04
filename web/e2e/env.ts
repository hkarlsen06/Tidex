import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const SECRETS = `${homedir()}/Documents/Privat/Utviklernøkler/Secrets/Tidex/clerk-dev.env`;

function readEnvFile(file: string): Record<string, string> {
  const entries = readFileSync(file, "utf8")
    .split("\n")
    .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
    .filter((m) => m !== null)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]);
  return Object.fromEntries(entries);
}

const dev = readEnvFile(fileURLToPath(new URL("../.env.development", import.meta.url)));

export const CONVEX_URL = dev.VITE_CONVEX_URL;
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
