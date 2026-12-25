import { afterEach, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";
import { modules } from "./convex-test-helpers";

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
  return { t, record, seed };
}

test("the install limit counts the same id that is stored, including long ids", async () => {
  const { record, seed } = diagnostics();
  const id = "a".repeat(80);
  await seed(119, () => id);
  await record(id + "1");
  await expect(record(id + "2")).rejects.toThrow(/rate_limited/);
  expect(await record("another-phone")).toEqual({ success: true });
});

test("rotating install ids cannot exceed the rolling anonymous quota", async () => {
  const { t, record } = diagnostics();
  const time = Date.parse("2026-12-22T09:59:59Z");
  setSystemTime(time);
  // One call short of the 3000 an hour that 50 rows share.
  await t.run(async (ctx) => {
    for (let shard = 0; shard < 50; shard++) {
      await ctx.db.insert("anonymous_diagnostic_limits", { shard, timestamps: Array(shard === 7 ? 59 : 60).fill(time) });
    }
  });
  setSystemTime(time + 2000);
  expect(await record("new-phone")).toEqual({ success: true });
  await expect(record("another-phone")).rejects.toThrow(/rate_limited/);
  setSystemTime(time + 3_600_001);
  expect(await record("another-phone")).toEqual({ success: true });
});
