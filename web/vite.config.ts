import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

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
  const env = loadEnv(mode, path("."));
  return {
    plugins: [tanstackRouter({ target: "react", autoCodeSplitting: true }), react(), tailwindcss()],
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
      proxy: { "/legal": { target: "https://tidex.no", changeOrigin: true } },
    },
    preview: {
      headers: { "Content-Security-Policy": previewCsp(env) },
      proxy: { "/legal": { target: "https://tidex.no", changeOrigin: true } },
    },
    build: { target: "es2022", sourcemap: true },
  };
});
