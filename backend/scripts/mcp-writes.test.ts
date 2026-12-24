import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import { setPay } from "../convex/lib/mcp/pay";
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

describe("set_pay on a job with dated pay changes", () => {
  const run = (t: Awaited<ReturnType<typeof account>>, args: Record<string, unknown>) => {
    const parsed = setPay.parse({ job: JOB, ...args });
    if (parsed.action !== "set") throw new Error("expected set");
    return t.mutation(internal.mcpPay.setPay, { user_id: USER, job: JOB, from_date: parsed.from_date, settings: parsed.settings, today: "2026-12-15" });
  };

  test("a change that later entries override says which dates still have their own pay", async () => {
    const t = await account();
    await t.run((ctx) => ctx.db.insert("wage_snapshots", wage("wage-june", { from_date: "2026-06-01", hourly_wage: 220 })));

    // Base pay covers the days before 1 June, so today's tax stays 30.
    const base = await run(t, { tax_percent: 35 });
    expect(base.job.current_pay).toMatchObject({ hourly_wage: 220, tax_percent: 30 });
    expect(base.later_pay_changes).toEqual(["2026-06-01"]);
    expect(base.note).toContain("2026-06-01");

    const march = await run(t, { from_date: "2026-03-01", tax_percent: 35 });
    expect(march.later_pay_changes).toEqual(["2026-06-01"]);

    // Nothing starts after the newest entry, so the change holds from its date on.
    const newest = await run(t, { from_date: "2026-06-01", tax_percent: 35 });
    expect(newest.job.current_pay).toMatchObject({ tax_percent: 35 });
    expect("later_pay_changes" in newest).toBe(false);
    expect("note" in newest).toBe(false);
  });
});
