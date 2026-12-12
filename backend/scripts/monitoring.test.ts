import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const modules = {
  "../convex/_generated/api.js": () => import("../convex/_generated/api"),
  "../convex/monitoring.ts": () => import("../convex/monitoring"),
};

test("the sign-in probe reports only whether the caller has an identity", async () => {
  const t = convexTest(schema, modules);
  expect(await t.query(api.monitoring.authenticated, {})).toBe(false);
  expect(await t.withIdentity({ subject: "probe" }).query(api.monitoring.authenticated, {})).toBe(true);
  expect(await t.run((ctx) => ctx.db.query("users").first())).toBeNull();
});
