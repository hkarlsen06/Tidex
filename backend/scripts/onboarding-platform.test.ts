import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

test("a pre-auth step keeps the platform only when the web sends one", async () => {
  const t = convexTest(schema, modules);
  const web = crypto.randomUUID();
  const ios = crypto.randomUUID();
  await t.mutation(api.onboarding.recordPreauthStep, { install_id: web, step: "welcome", platform: "web" });
  await t.mutation(api.onboarding.recordPreauthStep, { install_id: ios, step: "welcome" });
  const rows = await t.run((ctx) => ctx.db.query("onboarding_preauth_steps").collect());
  expect(rows.find((r) => r.install_id === web)?.platform).toBe("web");
  expect(rows.find((r) => r.install_id === ios)?.platform).toBeUndefined();
});
