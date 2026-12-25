import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import { saveJob, setPay } from "../convex/lib/mcp/pay";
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

// The mutations read today from the clock, so the tests that depend on the date set it.
const TODAY = new Date("2026-12-15T12:00:00Z");
afterEach(() => setSystemTime());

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

  test("a blank note removes the last note, and the reply no longer carries it", async () => {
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
    const result = await t.mutation(internal.mcpShifts.updateShift, { user_id: USER, id: "recurring:rec-1:2026-11-13", note: "" });
    expect(result.shift).toMatchObject({ id: "recurring:rec-1:2026-11-13" });
    expect(result.shift).not.toHaveProperty("note");
    const series = await t.run((ctx) => ctx.db.query("recurring_shifts").withIndex("by_uuid", (q) => q.eq("id", "rec-1")).unique());
    expect(series?.date_specific_notes).toBeUndefined();
  });
});

describe("set_pay on a job with dated pay changes", () => {
  const run = (t: Awaited<ReturnType<typeof account>>, args: Record<string, unknown>) => {
    const parsed = setPay.parse({ job: JOB, ...args });
    if (parsed.action !== "set") throw new Error("expected set");
    setSystemTime(TODAY);
    return t.mutation(internal.mcpPay.setPay, { user_id: USER, job: JOB, from_date: parsed.from_date, settings: parsed.settings });
  };

  const stored = (t: Awaited<ReturnType<typeof account>>) =>
    t.run(async (ctx) => Object.fromEntries((await ctx.db.query("wage_snapshots").collect()).map((s) => [s.from_date ?? "base", s])));

  test("a change reaches later entries that still had the old setting, up to the first with its own", async () => {
    const t = await account();
    await t.run(async (ctx) => {
      await ctx.db.insert("wage_snapshots", wage("raise", { from_date: "2026-06-01", hourly_wage: 220 }));
      await ctx.db.insert("wage_snapshots", wage("tax-card", { from_date: "2026-09-01", hourly_wage: 220, tax_percentage: 40 }));
      await ctx.db.insert("wage_snapshots", wage("later", { from_date: "2027-01-01", hourly_wage: 240 }));
    });

    const result = await run(t, { from_date: "2026-03-01", tax_percent: 35, hourly_wage: 210 });
    const pay = Object.fromEntries(Object.entries(await stored(t)).map(([from, s]) => [from, [s.hourly_wage, s.tax_percentage]]));
    expect(pay).toEqual({
      base: [200, 30],
      "2026-03-01": [210, 35],
      "2026-06-01": [220, 35],
      "2026-09-01": [220, 40],
      "2027-01-01": [240, 30],
    });

    expect(result.later_pay_changes).toEqual([
      { from_date: "2026-06-01", changed: ["tax"], kept: ["wage"] },
      { from_date: "2026-09-01", changed: [], kept: ["wage", "tax"] },
      { from_date: "2027-01-01", changed: [], kept: ["wage", "tax"] },
    ]);
    expect(result.note).toContain("already worked from 2026-03-01");
    expect(result.note).toContain("got the new one too: 2026-06-01 (tax).");
    // The overview in the result shows the pay after every write.
    expect(result.job.current_pay).toMatchObject({ hourly_wage: 220, tax_percent: 40 });

    // The same call again finds the pay as it is.
    const again = await run(t, { from_date: "2026-03-01", tax_percent: 35, hourly_wage: 210 });
    expect(again.changed).toBe(false);
    expect("later_pay_changes" in again || "note" in again).toBe(false);
  });

  test("a change to base pay reaches later entries, and one from a coming date says nothing about past shifts", async () => {
    const t = await account();
    await t.run((ctx) => ctx.db.insert("wage_snapshots", wage("raise", { from_date: "2026-06-01", hourly_wage: 220 })));

    const base = await run(t, { tax_percent: 35 });
    expect(base.job.current_pay).toMatchObject({ hourly_wage: 220, tax_percent: 35 });
    expect(base.later_pay_changes).toEqual([{ from_date: "2026-06-01", changed: ["tax"], kept: [] }]);
    expect(base.note).toContain("already worked on base pay");

    const coming = await run(t, { from_date: "2027-02-01", hourly_wage: 250 });
    expect("later_pay_changes" in coming || "note" in coming).toBe(false);
    expect((await stored(t))["2026-06-01"].hourly_wage).toBe(220);
  });

  test("leaving an agreement takes later copies of it along and keeps their own tax", async () => {
    const t = await account();
    await run(t, { tariff_type_id: "hk_retail", tariff_level: 1 });
    await run(t, { from_date: "2026-12-20", tax_percent: 20 });
    expect((await stored(t))["2026-12-20"]).toMatchObject({ tariff_type_id: "hk_retail", overtime: { followsAgreement: true } });

    await run(t, { hourly_wage: 260, supplements: [] });
    const { base, "2026-12-20": later } = await stored(t);
    expect(later).toMatchObject({ hourly_wage: 260, supplements: { rules: [] }, tax_percentage: 20 });
    expect([later.tariff_type_id, later.wage_level]).toEqual([undefined, undefined]);
    expect(later.overtime).toEqual(base.overtime);
  });
});

describe("add_shifts", () => {
  test("returns each shift with the hours and pay get_schedule shows for it", async () => {
    const t = await account();
    const added = await t.mutation(internal.mcpShifts.addShifts, {
      user_id: USER,
      shifts: [
        { date: "2026-11-10", start: "08:00", end: "16:00", note: "Open up" },
        { date: "2026-11-12", start: "22:00", end: "06:00" },
      ],
    });
    expect(added.added).toBe(2);
    expect(added.shifts[0]).toMatchObject({ date: "2026-11-10", note: "Open up", paid_hours: 8, gross_pay: 1600, net_pay: 1120 });

    const week = await t.query(internal.mcpShifts.getSchedule, { user_id: USER, from: "2026-11-09", to: "2026-11-15", include_events: false });
    expect(added.shifts).toEqual(week.shifts);

    // A repeated call adds nothing and still reports the pay.
    const again = await t.mutation(internal.mcpShifts.addShifts, { user_id: USER, shifts: [{ date: "2026-11-10", start: "08:00", end: "16:00" }] });
    expect(again).toMatchObject({ added: 0, already_existed: 1 });
    expect(again.shifts).toEqual([week.shifts[0]!]);
  });
});

describe("today in set_pay and save_job", () => {
  test("the pay in effect follows the user's own date, not the UTC date", async () => {
    const t = await account();
    await t.run(async (ctx) => {
      await ctx.db.insert("profiles", { id: USER, schedule_time_zone: "Pacific/Auckland", created_at: NOW, updated_at: NOW, revision: 1 });
      await ctx.db.insert("wage_snapshots", wage("wage-new-year", { from_date: "2027-01-01", hourly_wage: 250 }));
    });
    // Noon UTC on 31 December is already 1 January in Auckland.
    setSystemTime(new Date("2026-12-31T12:00:00Z"));

    const parsed = setPay.parse({ job: JOB, from_date: "2026-06-01", tax_percent: 35 });
    if (parsed.action !== "set") throw new Error("expected set");
    const changed = await t.mutation(internal.mcpPay.setPay, { user_id: USER, job: JOB, from_date: parsed.from_date, settings: parsed.settings });
    expect(changed.job.current_pay).toMatchObject({ hourly_wage: 250 });

    const created = saveJob.parse({ name: "Shop", hourly_wage: 300 });
    if (created.mode !== "create") throw new Error("expected create");
    const { mode: _mode, ...job } = created;
    const existing = await t.mutation(internal.mcpPay.createJob, { user_id: USER, ...job });
    expect(existing.already_existed).toBe(true);
    expect(existing.job.current_pay).toMatchObject({ hourly_wage: 250 });
  });
});

describe("send_message called again", () => {
  async function friends() {
    const t = convexTest(schema, modules);
    const [me, ola] = [crypto.randomUUID(), crypto.randomUUID()];
    await t.run(async (ctx) => {
      for (const id of [me, ola]) await ctx.db.insert("users", { id, clerk_user_id: `user_${id}`, created_at: NOW, revision: 1 });
      await ctx.db.insert("mcp_rate_limits", { user_id: me, window_start: Date.now(), calls: 1, writes: 1 });
    });
    await t.mutation(internal.sharing.startShare, { owner_id: me, target_id: ola, show_earnings: false });
    const send = (args: Record<string, unknown>) => t.mutation(internal.mcpSocial.sendMessage, { user_id: me, friend: ola, text: "Can you take Friday?", ...args });
    const stored = () => t.run((ctx) => ctx.db.query("messages").collect());
    const sends = () => t.run(async (ctx) => (await ctx.db.query("mcp_rate_limits").first())?.sends ?? 0);
    return { t, send, stored, sends };
  }

  test("the same text again within a minute is the first message, not a second one", async () => {
    const { send, stored, sends } = await friends();
    const first = await send({});
    expect("already_sent" in first).toBe(false);
    const again = await send({});
    expect(again).toMatchObject({ already_sent: true, message: { id: first.message.id } });
    expect(await stored()).toHaveLength(1);
    expect(await sends()).toBe(1);

    // Other text, and a call that brings its own client_id, always send.
    await send({ text: "Or Saturday?" });
    await send({ client_id: crypto.randomUUID() });
    expect(await stored()).toHaveLength(3);
  });

  test("the same text after more than a minute is a new message", async () => {
    const { t, send, stored } = await friends();
    const first = await send({});
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("messages").first())!;
      await ctx.db.patch(row._id, { created_at: new Date(Date.now() - 61_000).toISOString() });
    });
    const later = await send({});
    expect(later.message.id).not.toBe(first.message.id);
    expect(await stored()).toHaveLength(2);
  });
});
