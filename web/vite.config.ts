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

/** The Clerk Frontend API origin, which the publishable key encodes. */
const clerkOrigin = (env: Record<string, string>) => `https://${atob(env.VITE_CLERK_PUBLISHABLE_KEY.split("_")[2]).replace(/\$$/, "")}`;

/**
 * The /* headers from public/_headers, with the dev Clerk instance and local Convex added to the CSP,
 * so `vite preview` (and the e2e run) serve the app under the same headers as app.tidex.no.
 */
function previewHeaders(env: Record<string, string>): Record<string, string> {
  const block = readFileSync(path("./public/_headers"), "utf8").split(/^\/\*$/m)[1].split(/\n\s*\n/)[0];
  const headers: Record<string, string> = Object.fromEntries(block.trim().split("\n").map((line) => line.trim().split(/: (.+)/).slice(0, 2)));
  const convex = env.VITE_CONVEX_URL;
  const clerk = clerkOrigin(env);
  const extra: Record<string, string[]> = {
    "script-src": [clerk],
    "img-src": [convex],
    "connect-src": [clerk, convex, convex.replace(/^http/, "ws"), "https://clerk-telemetry.com"],
  };
  headers["Content-Security-Policy"] = headers["Content-Security-Policy"]
    .split("; ")
    .filter((d) => d !== "upgrade-insecure-requests")
    .map((d) => [d, ...(extra[d.split(" ")[0]] ?? [])].join(" "))
    .join("; ");
  return headers;
}

/**
 * Opens the connections that the first screen waits on while the entry script downloads: Clerk's script
 * (fetched without credentials), Clerk's API (with them), and the tidex.no config the gate reads.
 */
function preconnect(env: Record<string, string>): Plugin {
  const links = [
    { href: clerkOrigin(env), crossorigin: "" },
    { href: clerkOrigin(env) },
    { href: "https://tidex.no", crossorigin: "" },
  ];
  return {
    name: "tidex:preconnect",
    transformIndexHtml: () => links.map((attrs) => ({ tag: "link", attrs: { rel: "preconnect", ...attrs }, injectTo: "head-prepend" })),
  };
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
      preconnect(env),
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
      headers: previewHeaders(env),
    },
    build: { target: "es2022", sourcemap: true },
  };
});
