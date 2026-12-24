import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import { setPay } from "../convex/lib/mcp/pay";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";
import schema from "../convex/schema";

// An agreement entry's own hourly wage above or below the table (docs/agreement-wage-addition.md).

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);
const USER = "00000000-0000-4000-8000-000000000001";
const JOB = "00000000-0000-4000-8000-000000000002";
const ENTRY = "00000000-0000-4000-8000-000000000003";
const CUSTOM = "00000000-0000-4000-8000-000000000004";
const EXCLUDED = ["00000000-0000-4000-8000-0000000000ff"];
const now = "2026-12-16T00:00:00.000Z";
const CURRENT = "2026-12";
const OLDER = "2026-11";

// The mutations read today from the clock, so the tests that depend on the date set it.
const TODAY = new Date("2026-12-15T12:00:00Z");
afterEach(() => setSystemTime());
const retail = tariffCatalogue.find((e) => e.type.id === "hk_retail")!.version;
const level6 = retail.rates["6"]!;
const level5 = retail.rates["5"]!;

const agreementEntry = (fields: Record<string, unknown> = {}) => ({
  id: ENTRY,
  job_id: JOB,
  hourly_wage: 290.14,
  wage_level: 6,
  wage_addition: 18.5,
  tariff_type_id: "hk_retail",
  supplements: { rules: retail.supplements.rules },
  overtime: { ...retail.overtime, followsAgreement: true },
  ...fields,
});

async function seed() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    await ctx.db.insert("users", { id: USER, clerk_user_id: "user_a", created_at: now, revision: 1 });
    await ctx.db.insert("revision_counter", { value: 10 });
    await ctx.db.insert("jobs", { id: JOB, user_id: USER, name: "Shop", is_default: true, sort_order: 0, currency: "kr", created_at: now, updated_at: now, revision: 1 });
  });
  const device = t.withIdentity({ subject: "user_a", sid: "sess_a" });
  const insert = (row: Record<string, unknown>, payroll_revision = CURRENT) =>
    device.mutation(api.wageSnapshots.insert, { row: row as never, expected_user_id: USER, payroll_revision });
  const saved = () => t.run(async (ctx) => (await ctx.db.query("wage_snapshots").withIndex("by_uuid", (q) => q.eq("id", ENTRY)).unique())!);
  const update = async (set: Record<string, unknown>, clear: string[] = [], payroll_revision = CURRENT) =>
    device.mutation(api.wageSnapshots.update, {
      id: ENTRY,
      expected_revision: (await saved()).revision,
      set,
      clear: clear as never,
      expected_user_id: USER,
      payroll_revision,
    });
  return { t, device, insert, update, saved };
}

describe("the server keeps a wage addition only where it describes the wage", () => {
  test("an agreement entry keeps one it is saved with, and a custom entry drops it", async () => {
    const { insert, saved, t } = await seed();
    await insert(agreementEntry());
    expect((await saved()).wage_addition).toBe(18.5);
    await insert({ ...agreementEntry({ id: CUSTOM, from_date: "2027-01-01" }), wage_level: undefined, tariff_type_id: undefined });
    const custom = await t.run(async (ctx) => ctx.db.query("wage_snapshots").withIndex("by_uuid", (q) => q.eq("id", CUSTOM)).unique());
    expect(custom?.wage_addition).toBeUndefined();
  });

  test("a zero, unreadable or huge addition is refused", async () => {
    const { insert } = await seed();
    for (const wage_addition of [0, 10_000.01, -20_000]) {
      await expect(insert(agreementEntry({ wage_addition }))).rejects.toThrow("wage_snapshots_wage_addition_check");
    }
  });

  test("an older build that changes the wage leaves the whole wage, and the addition goes", async () => {
    const { insert, update, saved } = await seed();
    await insert(agreementEntry());
    // The older build's editor set level 5 at its table rate.
    await update({ wage_level: 5, hourly_wage: level5 }, [], OLDER);
    expect(await saved()).toMatchObject({ wage_level: 5, hourly_wage: level5 });
    expect((await saved()).wage_addition).toBeUndefined();
  });

  test("an older build that resends the same wage with another change keeps the addition", async () => {
    const { insert, update, saved } = await seed();
    await insert(agreementEntry());
    await update({ hourly_wage: 290.14, wage_level: 6, tax_enabled: true, tax_percentage: 30 }, [], OLDER);
    expect(await saved()).toMatchObject({ hourly_wage: 290.14, wage_addition: 18.5, tax_percentage: 30 });
  });

  test("a new build's level change carries the addition, and switching to custom pay drops it", async () => {
    const { insert, update, saved } = await seed();
    await insert(agreementEntry());
    await update({ wage_level: 5, hourly_wage: level5 + 18.5, wage_addition: 18.5 });
    expect(await saved()).toMatchObject({ wage_level: 5, wage_addition: 18.5 });
    await update({ hourly_wage: 300 }, ["wage_level", "tariff_type_id"], OLDER);
    expect((await saved()).wage_addition).toBeUndefined();
  });

  test("an older build pulls an entry with an addition", async () => {
    const { insert, device } = await seed();
    // Dated rules need a newer build on their own, so this entry has none.
    const undated = <T extends { dates?: string[] | null }>(rules: T[]) => rules.filter((rule) => rule.dates == null);
    await insert(agreementEntry({
      supplements: { rules: undated(retail.supplements.rules) },
      overtime: { ...retail.overtime, rules: undated(retail.overtime.rules), followsAgreement: true },
    }));
    const page = await device.query(api.sync.pull, { table: "wage_snapshots", after: 0 });
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({ hourly_wage: 290.14, wage_addition: 18.5 });
  });
});

describe("a new agreement period", () => {
  test("carries the addition on top of the new rate", async () => {
    const { t } = await seed();
    await t.run(async (ctx) => {
      await ctx.db.insert("wage_snapshots", { ...agreementEntry({ hourly_wage: 250, wage_addition: 40 }), user_id: USER, updated_at: now, revision: 1 });
    });
    const proposal = await t.query(internal.tariffMaintenance.correctionProposal, {
      job_id: JOB,
      expected_snapshot_id: ENTRY,
      expected_revision: 1,
      from_date: retail.effective_date,
      exclude_user_ids: EXCLUDED,
    });
    expect(proposal.proposed).toMatchObject({ hourly_wage: Math.round((level6 + 40) * 100) / 100, wage_addition: 40 });
  });
});

describe("moveWageTopUps", () => {
  const allDay = { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "23:59", rate: 18.5, origin: "local" };

  test("lists, then moves an all-day top-up into the wage and leaves other rules", async () => {
    const { t, saved } = await seed();
    const evening = { days: [1, 2], from: "18:00", to: "21:00", rate: 30, origin: "local" };
    await t.run(async (ctx) => {
      await ctx.db.insert("wage_snapshots", {
        ...agreementEntry({ hourly_wage: level6, wage_addition: undefined }),
        supplements: { rules: [...retail.supplements.rules, allDay, evening] },
        user_id: USER,
        updated_at: now,
        revision: 1,
      });
      // Custom pay has no table, so an all-day rule there stays.
      await ctx.db.insert("wage_snapshots", {
        ...agreementEntry({ id: CUSTOM, from_date: "2027-01-01", hourly_wage: 200, wage_level: undefined, tariff_type_id: undefined, wage_addition: undefined }),
        supplements: { rules: [{ ...allDay, origin: undefined }] },
        user_id: USER,
        updated_at: now,
        revision: 2,
      });
    });
    const dry = await t.mutation(internal.tariffMaintenance.moveWageTopUps, { dryRun: true, exclude_user_ids: EXCLUDED });
    expect(dry.entries).toEqual([
      {
        user_id: USER,
        job_id: JOB,
        snapshot_id: ENTRY,
        from_date: null,
        rate: 18.5,
        hourly_wage: { before: level6, after: Math.round((level6 + 18.5) * 100) / 100 },
        wage_addition: { before: null, after: 18.5 },
        status: "planned",
      },
    ]);
    expect((await saved()).revision).toBe(1);

    const run = await t.mutation(internal.tariffMaintenance.moveWageTopUps, { dryRun: false, exclude_user_ids: EXCLUDED });
    expect(run.entries.map((e) => e.status)).toEqual(["moved"]);
    const moved = await saved();
    expect(moved).toMatchObject({ hourly_wage: Math.round((level6 + 18.5) * 100) / 100, wage_addition: 18.5 });
    expect((moved.supplements as { rules: unknown[] }).rules).toEqual([...retail.supplements.rules, evening]);
    expect(moved.revision).toBeGreaterThan(10);

    const again = await t.mutation(internal.tariffMaintenance.moveWageTopUps, { dryRun: false, exclude_user_ids: EXCLUDED });
    expect(again.entries).toEqual([]);
  });
});

describe("set_pay on agreement pay", () => {
  async function mcp() {
    const { t, saved } = await seed();
    const run = (args: Record<string, unknown>) => {
      const parsed = setPay.parse({ job: JOB, ...args });
      if (parsed.action !== "set") throw new Error("expected set");
      setSystemTime(TODAY);
      return t.mutation(internal.mcpPay.setPay, { user_id: USER, job: JOB, settings: parsed.settings });
    };
    return { run, saved: () => t.run(async (ctx) => (await ctx.db.query("wage_snapshots").collect())[0]!), t };
  }

  test("an own wage saves the difference to the table, and get_pay reports both", async () => {
    const { run, saved } = await mcp();
    const result = await run({ tariff_type_id: "hk_retail", tariff_level: 6, hourly_wage: 290.14 });
    expect(await saved()).toMatchObject({ hourly_wage: 290.14, wage_level: 6, wage_addition: 18.5 });
    expect(result.job.current_pay).toMatchObject({ type: "tariff", hourly_wage: 290.14, agreement_rate: level6, wage_addition: 18.5 });
  });

  test("a level change keeps the addition, and another agreement starts at its table rate", async () => {
    const { run, saved } = await mcp();
    await run({ tariff_type_id: "hk_retail", tariff_level: 6, hourly_wage: level6 - 10 });
    await run({ tariff_type_id: "hk_retail", tariff_level: 5 });
    expect(await saved()).toMatchObject({ wage_level: 5, hourly_wage: Math.round((level5 - 10) * 100) / 100, wage_addition: -10 });
    // A tax change leaves the wage alone.
    await run({ tax_percent: 30 });
    expect(await saved()).toMatchObject({ wage_level: 5, wage_addition: -10 });
    const other = tariffCatalogue.find((e) => e.type.id === "bygg_allmenngjort")!.version;
    await run({ tariff_type_id: "bygg_allmenngjort", tariff_level: 1 });
    const switched = await saved();
    expect(switched).toMatchObject({ tariff_type_id: "bygg_allmenngjort", hourly_wage: other.rates["1"] });
    expect(switched.wage_addition).toBeUndefined();
  });

  test("the table rate clears the addition, and custom pay drops it", async () => {
    const { run, saved } = await mcp();
    await run({ tariff_type_id: "hk_retail", tariff_level: 6, hourly_wage: 300 });
    await run({ tariff_type_id: "hk_retail", tariff_level: 6, hourly_wage: level6 });
    expect((await saved()).wage_addition).toBeUndefined();
    await run({ tariff_type_id: "hk_retail", tariff_level: 6, hourly_wage: 300 });
    await run({ hourly_wage: 310, supplements: [] });
    expect(await saved()).toMatchObject({ hourly_wage: 310 });
    expect((await saved()).wage_addition).toBeUndefined();
  });

  test("hourly_wage with tariff fields still refuses custom pay fields", () => {
    expect(() => setPay.parse({ tariff_type_id: "hk_retail", tariff_level: 6, hourly_wage: 300, supplements: [] })).toThrow("not both");
  });
});
