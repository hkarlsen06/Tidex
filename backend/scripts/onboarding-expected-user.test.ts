import { expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

// The web keeps an account's unsent steps until that account is signed in again.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

async function addUser(t: ReturnType<typeof convexTest>) {
  const id = crypto.randomUUID();
  await t.run((ctx) => ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: new Date().toISOString(), revision: 1 }));
  return { id, as: t.withIdentity({ subject: `user_${id}`, sid: `sess_${id}` }) };
}

test("steps queued for one account are refused while another is signed in", async () => {
  const t = convexTest(schema, modules);
  const [a, b] = [await addUser(t), await addUser(t)];
  const steps = [{ step: "purpose_pay", reached_at: "2026-12-01T10:00:00.000Z" }];
  await expect(b.as.mutation(api.onboarding.recordSteps, { steps, platform: "web", expected_user_id: a.id })).rejects.toThrow(/wrong_user/);
  await a.as.mutation(api.onboarding.recordSteps, { steps, platform: "web", expected_user_id: a.id });
  // iOS sends no expected user.
  await b.as.mutation(api.onboarding.recordSteps, { steps: [{ step: "purpose_friends" }] });
  const rows = await t.run((ctx) => ctx.db.query("onboarding_funnel_steps").collect());
  expect(rows.map((r) => [r.user_id, r.step]).sort()).toEqual([[a.id, "purpose_pay"], [b.id, "purpose_friends"]].sort());
});
