import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { E2E_TOKEN_COOKIE } from "./e2e/browser/token.ts";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** E2E_AUTH=1 builds the e2e app, which signs a page in with an e2e token instead of Clerk. */
const E2E_AUTH = process.env.E2E_AUTH === "1";

/** Gives the app's @clerk/react imports e2e/browser/clerk.tsx, which itself imports the real package. */
function e2eAuth(): Plugin {
  const fake = path("./e2e/browser/clerk.tsx");
  return {
    name: "tidex:e2e-auth",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === "@clerk/react" && importer !== fake) return fake;
    },
  };
}

/** Fails any build without E2E_AUTH=1 whose output holds the e2e sign-in. */
function noE2eAuth(): Plugin {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]));
  return {
    name: "tidex:no-e2e-auth",
    apply: "build",
    writeBundle({ dir }) {
      const leaked = files(dir!).filter((file) => readFileSync(file, "utf8").includes(E2E_TOKEN_COOKIE));
      if (leaked.length > 0) throw new Error(`The build holds the e2e sign-in (${E2E_TOKEN_COOKIE}) in ${leaked.join(", ")}`);
    },
  };
}

/**
 * The production CSP from public/_headers, with the dev Clerk instance and local Convex added,
 * so `vite preview` (and the e2e run) load the app under the same policy as app.tidex.no.
 */
function previewCsp(env: Record<string, string>): string {
  const policy = readFileSync(path("./public/_headers"), "utf8").match(/Content-Security-Policy: (.+)/)![1];
  const convex = env.VITE_CONVEX_URL;
  const clerk = `https://${atob(env.VITE_CLERK_PUBLISHABLE_KEY.split("_")[2]).replace(/\$$/, "")}`;
  const extra: Record<string, string[]> = {
    "script-src": [clerk],
    "img-src": [convex],
    "connect-src": [clerk, convex, convex.replace(/^http/, "ws"), "https://clerk-telemetry.com"],
  };
  return policy
    .split("; ")
    .filter((d) => d !== "upgrade-insecure-requests")
    .map((d) => [d, ...(extra[d.split(" ")[0]] ?? [])].join(" "))
    .join("; ");
}

export default defineConfig(({ mode }) => {
  if (E2E_AUTH && mode === "production") throw new Error("E2E_AUTH=1 is for e2e builds only, never with --mode production");
  const env = loadEnv(mode, path("."));
  return {
    plugins: [
      tanstackRouter({ target: "react", autoCodeSplitting: true }),
      react(),
      tailwindcss(),
      E2E_AUTH ? e2eAuth() : noE2eAuth(),
    ],
    resolve: {
      alias: [
        { find: /^@\//, replacement: `${path("./src")}/` },
        { find: /^@convex\//, replacement: `${path("../backend/convex")}/` },
        { find: /^@payroll$/, replacement: path("../backend/convex/lib/shared/payroll/index.ts") },
        { find: /^@payroll\//, replacement: `${path("../backend/convex/lib/shared/payroll")}/` },
      ],
      // Backend files import convex from outside web/, which has no node_modules of its own.
      dedupe: ["convex", "react", "react-dom"],
    },
    server: {
      fs: { allow: [path("..")] },
    },
    preview: {
      headers: { "Content-Security-Policy": previewCsp(env) },
    },
    build: { target: "es2022", sourcemap: true },
  };
});
