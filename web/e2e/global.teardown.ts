import { rmSync } from "node:fs";
import { CONVEX_URL, SHARED_BACKEND } from "./env";

export default async function globalTeardown() {
  rmSync(new URL(`../.e2e/dist-${process.env.E2E_PORT}`, import.meta.url), { recursive: true, force: true });
  if (SHARED_BACKEND) return;
  // How often a commit was retried after a write conflict, from the throwaway backend's own metrics.
  const metrics = await fetch(`${CONVEX_URL}/metrics`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.text(), () => "");
  const value = (name: string) => metrics.match(new RegExp(`^convex_local_backend_occ_retries_total_${name} (\\S+)$`, "m"))?.[1];
  if (value("sum") !== undefined) console.log(`[e2e backend] ${value("sum")} OCC retries over ${value("count")} commits`);
}
