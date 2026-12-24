import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import schema from "../convex/schema";

// The write tools' mutations against convex-test's database, so each test reads back the rows
// a call left behind.

const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(new URL("../convex/", import.meta.url).pathname)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const USER = "user-1";
const JOB = "job-1";
const NOW = "2026-12-01T00:00:00.000Z";

const wage = (id: string, fields: Record<string, unknown> = {}) => ({
  id,
  user_id: USER,
  job_id: JOB,
  hourly_wage: 200,
  supplements: { rules: [] },
  overtime: { enabled: false, retainSupplements: false, rules: [], weeklyThresholdHours: 40 },
  tax_enabled: true,
  tax_percentage: 30,
  break_enabled: false,
  break_method: "proportional" as const,
  break_threshold_hours: 5.5,
  break_deduction_minutes: 30,
  created_at: NOW,
  updated_at: NOW,
  revision: 1,
  ...fields,
});

/** A user with the job "Shop" and its base pay. */
async function account() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id: USER, created_at: NOW, revision: 1 });
    await ctx.db.insert("jobs", {
      id: JOB,
      user_id: USER,
      name: "Shop",
      is_default: true,
      sort_order: 0,
      currency: "kr",
      created_at: NOW,
      updated_at: NOW,
      revision: 1,
    });
    await ctx.db.insert("wage_snapshots", wage("wage-base"));
  });
  return t;
}

describe("update_shift on one date of a repeating shift", () => {
  test("naming the job the series already has leaves that date's note alone", async () => {
    const t = await account();
    await t.run(async (ctx) => {
      await ctx.db.insert("recurring_shifts", {
        id: "rec-1",
        user_id: USER,
        job_id: JOB,
        start_time: "12:00",
        end_time: "16:00",
        repeat_interval_weeks: 0,
        selected_days: { "5": "2026-11-06" },
        exclusions: [],
        date_specific_notes: { "2026-11-13": "Bring keys" },
        created_at: NOW,
        updated_at: NOW,
        revision: 1,
      });
    });
    const result = await t.mutation(internal.mcpShifts.updateShift, { user_id: USER, id: "recurring:rec-1:2026-11-13", job: "Shop" });
    expect(result.shift).toMatchObject({ id: "recurring:rec-1:2026-11-13", note: "Bring keys" });
    const series = await t.run((ctx) => ctx.db.query("recurring_shifts").withIndex("by_uuid", (q) => q.eq("id", "rec-1")).unique());
    expect(series?.date_specific_notes).toEqual({ "2026-11-13": "Bring keys" });
    expect(series?.exclusions).toEqual([]);
  });
});
