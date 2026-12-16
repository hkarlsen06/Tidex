import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api } from "../convex/_generated/api";
import schema from "../convex/schema";

// A 3.4.0 phone (payroll revision 2026-11) on an account where a newer build or the web app saved
// pay rules it can't read: here a daily overtime limit the user set on one job.

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);
const USER = "00000000-0000-4000-8000-000000000001";
const CAFE = "00000000-0000-4000-8000-000000000002";
const SHOP = "00000000-0000-4000-8000-000000000003";
const CAFE_BASE = "00000000-0000-4000-8000-000000000011";
const SHOP_BASE = "00000000-0000-4000-8000-000000000012";
const CAFE_RAISE = "00000000-0000-4000-8000-000000000013";
const REMOVED = "00000000-0000-4000-8000-000000000014";
const now = "2026-12-16T00:00:00.000Z";
const OLDER = "2026-11";
const CURRENT = "2026-12";

const entry = (id: string, job: string, revision: number, fields: Record<string, unknown> = {}) => ({
  id,
  user_id: USER,
  job_id: job,
  hourly_wage: 200,
  supplements: { rules: [] },
  overtime: { enabled: true, weeklyThresholdHours: 40, rules: [] },
  updated_at: now,
  revision,
  ...fields,
});
const ownDailyLimit = { overtime: { enabled: true, weeklyThresholdHours: 40, dailyThresholdHours: 8, followsAgreement: false, rules: [] } };

async function seed() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id: USER, clerk_user_id: "user_a", created_at: now, revision: 1 });
    for (const [id, name] of [[CAFE, "Café"], [SHOP, "Shop"]]) {
      await ctx.db.insert("jobs", { id, user_id: USER, name, is_default: id === CAFE, sort_order: 0, currency: "kr", created_at: now, updated_at: now, revision: 1 });
    }
    await ctx.db.insert("wage_snapshots", entry(CAFE_BASE, CAFE, 1));
    await ctx.db.insert("wage_snapshots", entry(SHOP_BASE, SHOP, 2, ownDailyLimit));
    await ctx.db.insert("wage_snapshots", entry(CAFE_RAISE, CAFE, 3, { from_date: "2027-01-01", hourly_wage: 210 }));
    await ctx.db.insert("wage_snapshots", entry(REMOVED, SHOP, 4, { ...ownDailyLimit, from_date: "2026-12-01", deleted_at: now }));
  });
  return { t, phone: t.withIdentity({ subject: "user_a", sid: "sess_a" }) };
}

describe("an older build", () => {
  test("pulls every pay entry it can keep, and the rest once it is updated", async () => {
    const { phone } = await seed();
    const pull = (after: number, payroll_revision: string) => phone.query(api.sync.pull, { table: "wage_snapshots", after, payroll_revision });

    const first = await pull(0, OLDER);
    // The deletion arrives, because removing a row needs no pay rules.
    expect(first.rows.map((row) => row.id)).toEqual([CAFE_BASE, CAFE_RAISE, REMOVED]);
    expect(first).toMatchObject({ cursor: 1, done: true });
    // Pulling again sends the rows after the held one again, and nothing else.
    expect((await pull(first.cursor, OLDER)).rows.map((row) => row.id)).toEqual([CAFE_RAISE, REMOVED]);

    const updated = await pull(first.cursor, CURRENT);
    expect(updated.rows.map((row) => row.id)).toEqual([SHOP_BASE, CAFE_RAISE, REMOVED]);
    expect(updated).toMatchObject({ cursor: 4, done: true });
  });

  test("saves to its other jobs, while that job's pay and shifts wait for the update", async () => {
    const { phone } = await seed();
    const shift = (id: string, job: string) =>
      phone.mutation(api.userShifts.insert, {
        row: { id, job_id: job, shift_date: "2026-12-21", start_time: "08:00", end_time: "18:00" },
        expected_user_id: USER,
        payroll_revision: OLDER,
      });

    expect(await shift("00000000-0000-4000-8000-000000000021", CAFE)).toMatchObject({ status: "ok" });
    // It would show this shift's pay without the daily limit, so the refusal is the sign to update.
    await expect(shift("00000000-0000-4000-8000-000000000022", SHOP)).rejects.toThrow("payroll_update_required");
    await expect(
      phone.mutation(api.wageSnapshots.update, {
        id: SHOP_BASE,
        expected_user_id: USER,
        expected_revision: 2,
        set: { hourly_wage: 210, overtime: { enabled: true, weeklyThresholdHours: 40, rules: [] } },
        payroll_revision: OLDER,
      }),
    ).rejects.toThrow("payroll_update_required");
  });
});
