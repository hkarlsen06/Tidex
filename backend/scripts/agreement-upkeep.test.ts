import { describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import { upkeepAgreement, upkeepEntry } from "../convex/lib/agreementUpkeep";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";
import { supersededDefinitions, withVerifiedDailyLimit } from "../convex/lib/tariffCatalogue/history";
import type { OvertimeConfig, SupplementRule } from "../convex/lib/shared/payroll/types";
import schema from "../convex/schema";

const version = (id: string) => tariffCatalogue.find((entry) => entry.type.id === id)!.version;
const retail = version("hk_retail");
const handel = version("handel_nho");
const retailOvertime = retail.overtime as OvertimeConfig;
const { dailyThresholdHours: _daily, dailyThresholdFrom: _from, ...retailWithoutDaily } = retailOvertime;

// What the 2026-06-29 migration saved on HK entries before the catalogue: Sunday overtime also
// marked as applying on holidays, and no retainSupplements key.
const legacyRetailOvertime = {
  enabled: true,
  weeklyThresholdHours: 37.5,
  rules: retailOvertime.rules.map((rule) => (rule.days.length === 1 && rule.days[0] === 7 ? { ...rule, appliesOnHolidays: true } : rule)),
};
const nightRule: SupplementRule = { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "06:00", rate: 110, origin: "local" };

const retailAgreement = upkeepAgreement(retail, [{ effective_date: "2024-04-01", overtime: legacyRetailOvertime, supplements: retail.supplements }]);
const handelAgreement = upkeepAgreement(handel, []);

describe("the agreement upkeep", () => {
  test("adds the agreement's daily limit to an entry saved before it was supported", () => {
    const upkeep = upkeepEntry({ overtime: retailWithoutDaily, supplements: { rules: [...retail.supplements.rules, nightRule] } }, retailAgreement);
    expect(upkeep.overtime).toBe("corrected");
    expect(upkeep.set.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
    // The limit carries the day it starts, so the engines count it only on shifts from that day.
    expect(upkeep.set.overtime!.dailyThresholdFrom).toBe("2016-04-01");
    // The supplements are already the agreement's, with the user's own rule kept.
    expect(upkeep.supplements).toBe("current");
    expect(upkeep.set).not.toHaveProperty("supplements");
  });

  test("reads an iOS copy that writes retainSupplements: false and drops nulls", () => {
    const iosCopy = { ...retailWithoutDaily, premiumBaseMultiplier: null };
    expect(upkeepEntry({ overtime: iosCopy, supplements: retail.supplements }, retailAgreement).overtime).toBe("corrected");
  });

  test("leaves overtime the user changed", () => {
    for (const overtime of [
      { ...retailWithoutDaily, weeklyThresholdHours: 35 },
      { ...retailWithoutDaily, enabled: false },
      { ...retailOvertime, dailyThresholdHours: 8 },
      // Switching the daily limit off on an agreement entry.
      { ...retailWithoutDaily, followsAgreement: false },
      // Choosing the agreement's own values as the user's.
      { ...retailOvertime, followsAgreement: false },
    ]) {
      const upkeep = upkeepEntry({ overtime, supplements: retail.supplements }, retailAgreement);
      expect(upkeep.set).toEqual({});
      expect(["user", "unrecognised"]).toContain(upkeep.overtime);
    }
  });

  test("keeps an earlier agreement period's rules and adds the daily limit from the day it starts", () => {
    const upkeep = upkeepEntry({ overtime: legacyRetailOvertime, supplements: { rules: [] } }, retailAgreement);
    expect(upkeep.set.overtime).toEqual({ ...legacyRetailOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", followsAgreement: true });
    expect(upkeep.set).not.toHaveProperty("supplements");
  });

  test("corrects a copy of a superseded definition in full and keeps the local rules", () => {
    const superseded = supersededDefinitions.find((d) => d.tariff_type_id === "handel_nho")!;
    const upkeep = upkeepEntry({ overtime: superseded.overtime, supplements: { rules: [...superseded.supplements!.rules, nightRule] } }, handelAgreement);
    expect(upkeep.set.overtime).toEqual({ ...handel.overtime, followsAgreement: true });
    expect(upkeep.set.supplements).toEqual({ rules: [...handel.supplements.rules, nightRule] });
  });

  test("a later change to the daily limit or its start reaches entries that follow the agreement", () => {
    const tenHours = { ...retail, overtime: { ...retailOvertime, dailyThresholdHours: 10 } };
    const agreement = { ...upkeepAgreement(tenHours, []), superseded: [{ overtime: retailOvertime }] };
    for (const stored of [retailOvertime, { ...retailOvertime, followsAgreement: true }]) {
      const upkeep = upkeepEntry({ overtime: stored, supplements: retail.supplements }, agreement);
      expect(upkeep.set.overtime).toEqual({ ...tenHours.overtime, followsAgreement: true });
    }
    for (const stored of [
      { ...retailOvertime, dailyThresholdFrom: "2018-04-01", followsAgreement: true },
      { ...retailWithoutDaily, dailyThresholdHours: 9, followsAgreement: true },
      { ...legacyRetailOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2018-04-01", followsAgreement: true },
    ]) {
      const upkeep = upkeepEntry({ overtime: stored, supplements: retail.supplements }, retailAgreement);
      expect(upkeep.set.overtime!.dailyThresholdFrom).toBe("2016-04-01");
    }
  });

  test("an earlier period's copy keeps the limit off when the user switched it off", () => {
    const off = { ...legacyRetailOvertime, followsAgreement: false };
    expect(upkeepEntry({ overtime: off, supplements: { rules: [] } }, retailAgreement).set).toEqual({});
    // The editor compares an entry with the version for its date, which carries the same limit.
    const legacyVersion = { effective_date: "2024-04-01", overtime: legacyRetailOvertime };
    expect(withVerifiedDailyLimit(legacyVersion, retail).overtime).toEqual({ ...legacyRetailOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01" });
  });

  test("marks an unmarked copy of the agreement's daily limit, so older builds can sync it", () => {
    const upkeep = upkeepEntry({ overtime: retailOvertime, supplements: retail.supplements }, retailAgreement);
    expect(upkeep.set.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
  });

  test("changes nothing the second time", () => {
    for (const overtime of [retailWithoutDaily, legacyRetailOvertime]) {
      const first = upkeepEntry({ overtime, supplements: retail.supplements }, retailAgreement);
      const again = upkeepEntry({ overtime: first.set.overtime, supplements: retail.supplements }, retailAgreement);
      expect(again.set).toEqual({});
    }
  });
});

const root = new URL("../convex/", import.meta.url).pathname;
const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(root)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);
const USER = "00000000-0000-4000-8000-000000000001";
const SHOP = "00000000-0000-4000-8000-000000000002";
const CAFE = "00000000-0000-4000-8000-000000000003";
const now = "2026-12-15T00:00:00.000Z";

test("the daily run corrects agreement entries once and leaves wages and custom pay alone", async () => {
  const t = convexTest(schema, modules);
  const snapshot = (id: string, job: string, fields: Record<string, unknown>) => ({
    id,
    user_id: USER,
    job_id: job,
    hourly_wage: 230.5,
    supplements: { rules: [] },
    overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] },
    updated_at: now,
    revision: 1,
    ...fields,
  });
  await t.run(async (ctx) => {
    for (const [id, name] of [[SHOP, "Shop"], [CAFE, "Café"]]) {
      await ctx.db.insert("jobs", { id, user_id: USER, name, is_default: id === SHOP, sort_order: 0, currency: "kr", created_at: now, updated_at: now, revision: 1 });
    }
    await ctx.db.insert("tariff_versions", {
      id: "00000000-0000-4000-8000-000000000010",
      tariff_type_id: "hk_retail",
      effective_date: "2024-04-01",
      rates: { "1": 200 },
      supplements: { rules: [] },
      overtime: legacyRetailOvertime,
    });
    await ctx.db.insert("user_shifts", {
      id: "00000000-0000-4000-8000-000000000020",
      user_id: USER,
      job_id: SHOP,
      shift_date: "2025-02-03",
      start_time: "10:00",
      end_time: "18:00",
      updated_at: now,
      revision: 1,
    } as never);
    // The shop's base entry from the database era, and a 2026 entry from the first catalogue.
    await ctx.db.insert("wage_snapshots", snapshot("00000000-0000-4000-8000-000000000031", SHOP, {
      wage_level: 1, tariff_type_id: "hk_retail", overtime: legacyRetailOvertime,
    }));
    await ctx.db.insert("wage_snapshots", snapshot("00000000-0000-4000-8000-000000000032", SHOP, {
      from_date: "2026-06-01", wage_level: 1, tariff_type_id: "hk_retail", overtime: retailWithoutDaily,
      supplements: { rules: [...retail.supplements.rules, nightRule] },
    }));
    // Custom pay at the café.
    await ctx.db.insert("wage_snapshots", snapshot("00000000-0000-4000-8000-000000000033", CAFE, {}));
  });

  const preview = await t.query(internal.agreementUpkeep.preview, { cursor: null });
  expect(preview.writes.map((w) => w.id).sort()).toEqual(["00000000-0000-4000-8000-000000000031", "00000000-0000-4000-8000-000000000032"]);

  expect(await t.mutation(internal.agreementUpkeep.run, {})).toEqual({ corrected: 2, skipped: [], done: true });
  const rows = await t.run(async (ctx) => await ctx.db.query("wage_snapshots").collect());
  const byId = new Map(rows.map((row) => [row.id, row]));
  expect(byId.get("00000000-0000-4000-8000-000000000031")!.overtime).toEqual({ ...legacyRetailOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", followsAgreement: true });
  const dated = byId.get("00000000-0000-4000-8000-000000000032")!;
  expect(dated.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
  expect(dated.supplements).toEqual({ rules: [...retail.supplements.rules, nightRule] });
  expect(dated.revision).toBeGreaterThan(1);
  for (const row of rows) expect(row.hourly_wage).toBe(230.5);
  expect(byId.get("00000000-0000-4000-8000-000000000033")!.revision).toBe(1);

  expect(await t.mutation(internal.agreementUpkeep.run, {})).toEqual({ corrected: 0, skipped: [], done: true });
});
