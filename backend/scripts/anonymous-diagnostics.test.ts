import { afterEach, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

afterEach(() => setSystemTime());

function diagnostics() {
  const t = convexTest(schema, modules);
  const record = (install_id: string) =>
    t.mutation(api.diagnostics.recordAuthEvent, { event_type: "app_launch", metadata: { install_id } });
  const seed = (count: number, install: (i: number) => string) =>
    t.run(async (ctx) => {
      const now = new Date().toISOString();
      for (let i = 0; i < count; i++) {
        await ctx.db.insert("auth_diagnostic_events", {
          id: crypto.randomUUID(), occurred_at: now, created_at: now,
          event_type: "app_launch", severity: "info", metadata: { install_id: install(i) },
        });
      }
    });
  return { record, seed };
}

test("the install limit counts the same id that is stored, including long ids", async () => {
  const { record, seed } = diagnostics();
  const id = "a".repeat(80);
  await seed(119, () => id);
  await record(id + "1");
  await expect(record(id + "2")).rejects.toThrow(/rate_limited/);
  expect(await record("another-phone")).toEqual({ success: true });
});

test("rotating install ids cannot exceed the rolling anonymous quota across rollout", async () => {
  const { record, seed } = diagnostics();
  const time = Date.parse("2026-12-22T09:59:59Z");
  setSystemTime(time);
  await seed(2999, (i) => String(i));
  setSystemTime(time + 2000);
  expect(await record("new-phone")).toEqual({ success: true });
  await expect(record("another-phone")).rejects.toThrow(/rate_limited/);
  setSystemTime(time + 3_600_001);
  expect(await record("another-phone")).toEqual({ success: true });
});
