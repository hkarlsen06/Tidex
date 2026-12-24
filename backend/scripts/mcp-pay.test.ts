import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { convexTest } from "convex-test";
import { internal } from "../convex/_generated/api";
import type { Doc } from "../convex/_generated/dataModel";
import { workedEarningsReport } from "../convex/lib/mcp/earnings";
import {
  archiveRefusal,
  findTariffs,
  getTariff,
  jobView,
  payPeriodView,
  paySnapshotView,
  placement,
  saveJob,
  setPay,
  snapshotFields,
  snapshotInEffect,
  snapshotRow,
  snapshotUpdate,
  stackingWarnings,
  type StoredSnapshot,
} from "../convex/lib/mcp/pay";
import { ToolError } from "../convex/lib/mcp/shiftTimes";
import type { LiveActivityRegularShift } from "../convex/lib/shared/liveActivityScheduling";
import type { SupplementRule } from "../convex/lib/shared/payroll/types";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";
import { applicableWageSnapshot, asRegularShift, asSnapshot } from "../convex/liveActivities";
import schema from "../convex/schema";
import { buildFixture, FIXTURE_PATH } from "./mcp-contract-fixture";

const modules = Object.fromEntries(
  [...new Bun.Glob("**/*.{ts,js}").scanSync(new URL("../convex/", import.meta.url).pathname)]
    .filter((path) => !path.endsWith(".d.ts"))
    .map((path) => [`../convex/${path}`, () => import(`../convex/${path}`)]),
);

const USER = "user-1";
const JOB = "job-1";

// The mutations read today from the clock, so the tests that depend on the date set it.
const TODAY = new Date("2026-12-15T12:00:00Z");
afterEach(() => setSystemTime());
function settings(args: Record<string, unknown>) {
  const parsed = setPay.parse({ job: JOB, ...args });
  if (parsed.action !== "set") throw new Error("expected set");
  return parsed.settings;
}
const newPay = (args: Record<string, unknown>, currency = "kr") => snapshotFields(settings(args), null, { date: "2026-11-20", currency });

function storedSnapshot(id: string, fromDate: string | undefined, fields: ReturnType<typeof newPay>) {
  return { ...snapshotRow(id, JOB, fromDate, fields), user_id: USER, revision: 1, updated_at: "2026-11-20T00:00:00.000Z" };
}

/** Gross pay for one-off shifts, as get_earnings prices them. */
function gross(snapshots: ReturnType<typeof storedSnapshot>[], shifts: [date: string, start: string, end: string][]) {
  const priced = snapshots.map((s) => asSnapshot(s as unknown as Doc<"wage_snapshots">));
  const dates = shifts.map(([date]) => date).sort();
  return workedEarningsReport({
    from: dates[0]!,
    to: dates.at(-1)!,
    regular: shifts.map(([date, start, end], i) =>
      asRegularShift({ id: `s${i}`, user_id: USER, job_id: JOB, shift_date: date, start_time: start, end_time: end } as Doc<"user_shifts">),
    ),
    recurring: [],
    jobs: [{ id: JOB, name: "Job", currency: "kr" }],
    adjustments: [],
    snapshotFor: (shift) => applicableWageSnapshot(shift, priced),
    snapshotForJobDate: (jobId, date) =>
      applicableWageSnapshot({ user_id: USER, job_id: jobId, shift_date: date } as LiveActivityRegularShift, priced),
  }).totals[0]!.gross_pay;
}

const refused = (run: () => unknown) => {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError);
    return (error as Error).message;
  }
  throw new Error("expected a refusal");
};

describe("tariff pay", () => {
  const retail = tariffCatalogue.find((e) => e.type.id === "hk_retail")!;
  const level = retail.version.categories.at(-1)!.level;

  test("a tariff level pays that level's rate with the agreement's supplements and overtime", () => {
    const pay = newPay({ tariff_type_id: "hk_retail", tariff_level: level });
    expect(pay.hourly_wage).toBe(retail.version.rates[String(level)]);
    expect(pay.wage_level).toBe(level);
    expect(pay.tariff_type_id).toBe("hk_retail");
    expect(pay.supplements).toEqual(retail.version.supplements);
    expect(pay.overtime).toEqual({ ...retail.version.overtime, followsAgreement: true });
  });

  test("custom pay carries no agreement marker, also when switched from a tariff", () => {
    const tariff = newPay({ tariff_type_id: "hk_retail", tariff_level: level });
    const switched = snapshotFields(settings({ hourly_wage: 200, supplements: [], overtime_weekly_hours: 37.5 }), tariff, { date: "2026-12-01", currency: "kr" });
    expect(switched.overtime).not.toHaveProperty("followsAgreement");
    expect(newPay({ hourly_wage: 200 }).overtime).not.toHaveProperty("followsAgreement");
  });

  test("changing only the tax keeps the stored overtime and its marker", () => {
    const tariff = newPay({ tariff_type_id: "hk_retail", tariff_level: level });
    const taxed = snapshotFields(settings({ tax_enabled: true, tax_percent: 30 }), tariff, { date: "2026-12-01", currency: "kr" });
    expect(taxed.overtime).toEqual(tariff.overtime);
  });

  test("another level on the same agreement keeps overtime the user changed, and another agreement brings its own", () => {
    // Overtime turned off in the pay editor, which marks it as no longer the agreement's.
    const own = { enabled: false, weeklyThresholdHours: 40, retainSupplements: false, rules: [], followsAgreement: false };
    const base = { ...newPay({ tariff_type_id: "hk_retail", tariff_level: retail.version.categories[0]!.level }), overtime: own };
    const on = { date: "2026-12-01", currency: "kr" };
    expect(snapshotFields(settings({ tariff_type_id: "hk_retail", tariff_level: level }), base, on).overtime).toEqual(own);
    const other = snapshotFields(settings({ tariff_type_id: "butikk_nho", tariff_level: 1 }), base, on);
    expect(other.overtime).toMatchObject({ enabled: true, followsAgreement: true });
  });

  test("overtime an older build saved without the marker counts as the user's unless it copies the agreement", () => {
    const first = retail.version.categories[0]!.level;
    const on = { date: "2026-12-01", currency: "kr" };
    const change = settings({ tariff_type_id: "hk_retail", tariff_level: level });
    // The user's own week and one rate, saved by a build that drops followsAgreement.
    const own = { enabled: true, weeklyThresholdHours: 35, retainSupplements: true, rules: [{ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 40 }] };
    const edited = { ...newPay({ tariff_type_id: "hk_retail", tariff_level: first }), overtime: own };
    expect(snapshotFields(change, edited, on).overtime).toEqual(own);
    // The agreement's own overtime without the marker is still the agreement's.
    const { followsAgreement: _marker, ...copy } = newPay({ tariff_type_id: "hk_retail", tariff_level: first }).overtime;
    const copied = { ...newPay({ tariff_type_id: "hk_retail", tariff_level: first }), overtime: copy };
    expect(snapshotFields(change, copied, on).overtime).toEqual({ ...retail.version.overtime, followsAgreement: true });
  });

  test("negative and three-digit tariff levels are accepted when the tariff has them", () => {
    const entry = tariffCatalogue.find((e) => e.version.categories.some((c) => c.level >= 100))!;
    const high = entry.version.categories.find((c) => c.level >= 100)!.level;
    expect(newPay({ tariff_type_id: entry.type.id, tariff_level: high }).hourly_wage).toBe(entry.version.rates[String(high)]);
    expect(newPay({ tariff_type_id: "hk_retail", tariff_level: -1 }).wage_level).toBe(-1);
  });

  test("a level the tariff lacks is refused with the levels it has", () => {
    expect(refused(() => newPay({ tariff_type_id: "hk_retail", tariff_level: 99 }))).toContain("Levels:");
  });

  test("tariff pay is refused for a job paid in another currency", () => {
    expect(refused(() => newPay({ tariff_type_id: "hk_retail", tariff_level: level }, "$"))).toContain("kr");
    expect(refused(() => saveJob.parse({ name: "Shop", currency: "€", tariff_type_id: "hk_retail", tariff_level: level }))).toContain("kr");
    const created = saveJob.parse({ name: "Shop", tariff_type_id: "hk_retail", tariff_level: level });
    expect(created.mode === "create" && created.currency).toBe("kr");
  });

  test("a date before the catalogue's rates is refused", () => {
    expect(
      refused(() => snapshotFields(settings({ tariff_type_id: "hk_retail", tariff_level: level }), null, { date: "2025-01-01", currency: "kr" })),
    ).toContain("custom pay");
  });

  test("find_tariffs inspects one tariff and searches by Norwegian name, auto-including levels on narrow matches", () => {
    expect(getTariff("hk_retail").levels).toHaveLength(retail.version.categories.length);
    const narrow = findTariffs({ search: "renhold" });
    const variants = narrow.tariffs!.flatMap((f) => f.variants);
    expect(variants.map((v) => v.tariff_type_id)).toContain("cleaning_nho_375");
    expect(variants.map((v) => v.tariff_type_id)).not.toContain("hk_retail");
    expect(variants[0]!.levels).toBeDefined();
  });
});

describe("custom pay", () => {
  test("a raise from a date pays the new wage from that date and the old one before it", () => {
    const baseline = storedSnapshot("w1", undefined, newPay({ hourly_wage: 200, break_enabled: false }));
    const raise = storedSnapshot(
      "w2",
      "2026-12-15",
      snapshotFields(settings({ hourly_wage: 230 }), snapshotInEffect([baseline], "2026-12-15"), {
        date: "2026-12-15",
        currency: "kr",
      }),
    );
    expect(gross([baseline, raise], [["2026-12-14", "10:00", "14:00"]])).toBe(800);
    expect(gross([baseline, raise], [["2026-12-15", "10:00", "14:00"]])).toBe(920);
  });

  test("a raise keeps the supplements, overtime, tax and breaks of the pay in effect", () => {
    const base = newPay({
      hourly_wage: 200,
      supplements: [{ days: [6], from: "00:00", to: "24:00", amount: 50 }],
      overtime_enabled: true,
      tax_percent: 30,
      break_minutes: 45,
    });
    const raised = snapshotFields(settings({ hourly_wage: 230 }), base, { date: "2026-12-15", currency: "kr" });
    expect(raised).toEqual({ ...base, hourly_wage: 230 });
  });

  test("updating only overtime or supplements on a custom job keeps its existing hourly wage", () => {
    const base = newPay({ hourly_wage: 215, break_enabled: false });
    const updated = snapshotFields(settings({ overtime_weekly_hours: 37.5 }), base, { date: "2026-12-01", currency: "kr" });
    expect(updated.hourly_wage).toBe(215);
    expect(updated.overtime.enabled).toBe(true);
    expect(updated.overtime.weeklyThresholdHours).toBe(37.5);
  });

  test("new overtime hours keep the overtime rates the user set in the app", () => {
    // One rate of 40% all week, with supplements kept on overtime hours, as the pay editor saves it.
    const own = {
      enabled: true,
      weeklyThresholdHours: 40,
      dailyThresholdHours: 9,
      retainSupplements: true,
      rules: [{ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 40 }],
    };
    const base = { ...newPay({ hourly_wage: 215, break_enabled: false }), overtime: own };
    const on = { date: "2026-12-01", currency: "kr" };
    expect(snapshotFields(settings({ overtime_weekly_hours: 37.5 }), base, on).overtime).toEqual({ ...own, weeklyThresholdHours: 37.5 });
    expect(snapshotFields(settings({ overtime_enabled: true }), base, on).overtime).toEqual(own);
    const { dailyThresholdHours: _removed, ...weeklyOnly } = own;
    expect(snapshotFields(settings({ overtime_daily_hours: 0 }), base, on).overtime).toEqual(weeklyOnly);
    // Overtime that was off has no rates of its own, so it gets the standard ones.
    expect(snapshotFields(settings({ overtime_enabled: true }), newPay({ hourly_wage: 215 }), on).overtime.rules).toHaveLength(4);
  });

  test("overtime switched off keeps its hours and rates, so switching it on brings them back", () => {
    const own = {
      enabled: true,
      weeklyThresholdHours: 37.5,
      retainSupplements: true,
      rules: [{ days: [1, 2, 3, 4, 5, 6, 7], appliesOnHolidays: true, from: "00:00", to: "24:00", percent: 40 }],
    };
    const base = { ...newPay({ hourly_wage: 100, break_enabled: false }), overtime: own };
    const on = { date: "2026-12-01", currency: "kr" };
    const off = snapshotFields(settings({ overtime_enabled: false }), base, on);
    expect(off.overtime).toEqual({ ...own, enabled: false });
    // Five 9-hour days pay no overtime while it is off.
    const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"].map((d): [string, string, string] => [d, "08:00", "17:00"]);
    expect(gross([storedSnapshot("w1", undefined, off)], week)).toBe(4500);
    expect(snapshotFields(settings({ overtime_enabled: true }), off, on).overtime).toEqual(own);
  });

  test("a supplement adds its amount per hour in its window, including across midnight", () => {
    const night = storedSnapshot(
      "w1",
      undefined,
      newPay({
        hourly_wage: 100,
        supplements: [{ days: [1, 2, 3, 4, 5, 6, 7], from: "22:00", to: "06:00", amount: 20 }],
        break_enabled: false,
      }),
    );
    expect(gross([night], [["2026-12-09", "20:00", "02:00"]])).toBe(6 * 100 + 4 * 20);
  });

  test("overtime pays 50% extra above the weekly threshold", () => {
    const pay = (args: Record<string, unknown>) =>
      storedSnapshot("w1", undefined, newPay({ hourly_wage: 100, break_enabled: false, ...args }));
    const week: [string, string, string][] = ["07", "08", "09", "10"].map((d) => [`2026-12-${d}`, "08:00", "18:00"]);
    expect(gross([pay({ overtime_enabled: false })], week)).toBe(4000);
    expect(gross([pay({ overtime_weekly_hours: 37.5 })], week)).toBe(4000 + 2.5 * 50);
  });

  test("a new kr job deducts the app's default break and a job in another currency doesn't", () => {
    expect(newPay({ hourly_wage: 200 }).break_enabled).toBe(true);
    expect(newPay({ hourly_wage: 20 }, "$").break_enabled).toBe(false);
  });

  test("tax needs a percentage when turned on without one, and tax_percent alone turns tax on", () => {
    expect(refused(() => newPay({ hourly_wage: 200, tax_enabled: true }))).toContain("tax_percent");
    const withTax = newPay({ hourly_wage: 200, tax_percent: 28 });
    expect(withTax.tax_enabled).toBe(true);
    expect(withTax.tax_percentage).toBe(28);
  });

  test("invalid supplement rules are refused with what to fix", () => {
    const supplement = (rule: Record<string, unknown>) => () =>
      settings({ hourly_wage: 200, supplements: [{ days: [1], from: "18:00", to: "21:00", ...rule }] });
    expect(refused(supplement({ amount: 20, percent: 10 }))).toContain("exactly one of amount");
    expect(refused(supplement({}))).toContain("exactly one of amount");
    expect(refused(supplement({ days: [], amount: 20 }))).toContain("weekdays");
    expect(refused(supplement({ days: [8], amount: 20 }))).toContain("from 1 to 7");
    expect(refused(supplement({ to: "18:00", amount: 20 }))).toContain("same time");
    expect(refused(supplement({ from: "6pm", amount: 20 }))).toContain("time like");
    expect(refused(supplement({ amount: -5 }))).toContain("above 0");
    expect(refused(supplement({ amount: 20, rate: 20 }))).toContain("Unknown argument");
  });
});

describe("supplements that add on top", () => {
  const window = { days: [6], from: "17:00", to: "21:00" };
  const rules = (...extra: Record<string, unknown>[]) => [{ ...window, amount: 30, ...extra[0] }, { ...window, percent: 100, ...extra[1] }];
  const stored = (supplements: Record<string, unknown>[]) =>
    storedSnapshot("w1", undefined, newPay({ hourly_wage: 215, supplements, break_enabled: false }));
  const groups = (snapshot: ReturnType<typeof storedSnapshot>) =>
    (snapshot.supplements as { rules: { stackingGroup?: string }[] }).rules.map((r) => r.stackingGroup);

  test("adds_on_top gives each rule its own add-on group and no flag stores no group", () => {
    const both = groups(stored(rules({ adds_on_top: true }, { adds_on_top: true })));
    expect(both[0]).toStartWith("add-on:");
    expect(both[1]).toStartWith("add-on:");
    expect(both[0]).not.toBe(both[1]);
    expect(groups(stored(rules()))).toEqual([undefined, undefined]);
    expect(groups(stored(rules({ adds_on_top: false }, {})))).toEqual([undefined, undefined]);
  });

  test("a rule with an add-on group reads back as adds_on_top, so a read then write keeps it", () => {
    const snapshot = stored(rules({}, { adds_on_top: true }));
    const view = paySnapshotView({ ...snapshot, id: "w1" }, { includeSupplements: true });
    const shown = view.supplements as Record<string, unknown>[];
    expect(shown[0]).not.toHaveProperty("adds_on_top");
    expect(shown[1]!.adds_on_top).toBe(true);
    const rewritten = stored(shown);
    expect(groups(rewritten)[0]).toBeUndefined();
    expect(groups(rewritten)[1]).toStartWith("add-on:");
  });

  test("overlapping supplements pay the highest one unless the percent rule adds on top", () => {
    const saturday: [string, string, string][] = [["2026-12-05", "17:00", "21:00"]];
    expect(gross([stored(rules())], saturday)).toBe(1720);
    expect(gross([stored(rules({}, { adds_on_top: true }))], saturday)).toBe(1840);
  });

  test("adds_on_top must be a boolean", () => {
    expect(refused(() => settings({ hourly_wage: 200, supplements: [{ ...window, amount: 20, adds_on_top: "yes" }] }))).toContain("adds_on_top");
  });
});

describe("local supplements on top of an agreement", () => {
  const night = { days: [1, 2, 3, 4, 5, 6, 7], from: "00:00", to: "06:00", amount: 110 };
  const retail = tariffCatalogue.find((e) => e.type.id === "hk_retail")!.version;
  const withNight = () => newPay({ tariff_type_id: "hk_retail", tariff_level: 1, local_supplements: [night], break_enabled: false });
  const rulesOf = (fields: ReturnType<typeof newPay>) => (fields.supplements as { rules: { origin?: string }[] }).rules;

  test("pays the employer's night supplement next to the agreement's own rules", () => {
    const pay = withNight();
    expect(rulesOf(pay).filter((r) => r.origin !== "local")).toEqual(retail.supplements.rules);
    expect(rulesOf(pay).filter((r) => r.origin === "local")).toHaveLength(1);
    // Tuesday 22:00 to Wednesday 06:00: 45 kr until midnight, then the local 110 kr.
    expect(gross([storedSnapshot("w1", undefined, pay)], [["2026-12-08", "22:00", "06:00"]])).toBeCloseTo(8 * 195.04 + 2 * 45 + 6 * 110, 6);
  });

  test("a level change keeps them, and an empty list removes only them", () => {
    const base = withNight();
    const raised = snapshotFields(settings({ tariff_type_id: "hk_retail", tariff_level: 2 }), base, { date: "2026-12-15", currency: "kr" });
    expect(raised.hourly_wage).toBe(retail.rates["2"]);
    expect(rulesOf(raised)).toEqual(rulesOf(base));
    const cleared = snapshotFields(settings({ local_supplements: [] }), base, { date: "2026-12-15", currency: "kr" });
    expect(rulesOf(cleared)).toEqual(retail.supplements.rules);
    expect(cleared.wage_level).toBe(1);
  });

  test("are refused for custom pay, which takes supplements instead", () => {
    expect(refused(() => newPay({ hourly_wage: 200, local_supplements: [night] }))).toContain("supplements");
    const custom = newPay({ hourly_wage: 200 });
    expect(refused(() => snapshotFields(settings({ local_supplements: [night] }), custom, { date: "2026-12-15", currency: "kr" }))).toContain(
      "custom pay",
    );
  });

  test("read back apart from the agreement's rules, so a read then write keeps them", () => {
    const pay = withNight();
    const view = paySnapshotView({ ...storedSnapshot("w1", undefined, pay), id: "w1" }, { includeSupplements: true });
    expect(view.supplements).toHaveLength(retail.supplements.rules.length);
    expect(view.local_supplements).toEqual([{ days: night.days, from: "00:00", to: "06:00", amount: 110 }]);
    const rewritten = snapshotFields(settings({ local_supplements: view.local_supplements }), pay, { date: "2026-12-15", currency: "kr" });
    expect(snapshotUpdate(storedSnapshot("w1", undefined, pay), rewritten)).toBeNull();
  });
});

describe("a break at a fixed time after the shift starts", () => {
  test("needs an offset, and an offset alone chooses the method", () => {
    expect(refused(() => newPay({ hourly_wage: 200, break_method: "fixed_offset" }))).toContain("break_offset_minutes");
    const pay = newPay({ hourly_wage: 200, break_offset_minutes: 120 });
    expect(pay.break_method).toBe("fixed_offset");
    expect(pay.break_offset_minutes).toBe(120);
  });

  test("refuses an offset for another method or outside the editors' range", () => {
    expect(refused(() => newPay({ hourly_wage: 200, break_method: "end_of_shift", break_offset_minutes: 120 }))).toContain("fixed_offset");
    for (const offset of [-1, 721, 90.5]) {
      expect(refused(() => newPay({ hourly_wage: 200, break_offset_minutes: offset }))).toContain("break_offset_minutes");
    }
  });

  test("deducts the minutes at that time, and another method clears the offset", () => {
    const fixed = storedSnapshot(
      "w1",
      undefined,
      newPay({ hourly_wage: 200, supplements: [{ days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", amount: 22 }], break_offset_minutes: 210 }),
    );
    // Monday 15:00-23:00: the break 18:30-19:00 takes half an hour of the evening supplement.
    expect(gross([fixed], [["2026-12-07", "15:00", "23:00"]])).toBeCloseTo(7.5 * 200 + 2.5 * 22, 6);
    const view = paySnapshotView({ ...fixed, id: "w1" }, { includeSupplements: false });
    expect(view.break_offset_minutes).toBe(210);
    const proportional = snapshotFields(settings({ break_method: "proportional" }), fixed, { date: "2026-12-15", currency: "kr" });
    expect(snapshotUpdate(fixed, proportional)?.clear).toEqual(["break_offset_minutes"]);
  });
});

describe("saving pay", () => {
  test("setting pay that is already stored changes nothing", () => {
    const fields = newPay({ hourly_wage: 200 });
    expect(snapshotUpdate(storedSnapshot("w1", undefined, fields), fields)).toBeNull();
  });

  test("switching from tariff to custom pay clears the tariff level", () => {
    const tariff = storedSnapshot("w1", undefined, newPay({ tariff_type_id: "hk_retail", tariff_level: 1 }));
    const custom = snapshotFields(settings({ hourly_wage: 250, supplements: [] }), tariff, { date: "2026-11-20", currency: "kr" });
    const update = snapshotUpdate(tariff, custom);
    expect(update?.clear).toEqual(["wage_level", "tariff_type_id"]);
    expect(update?.set.supplements).toEqual({ rules: [] });
  });

  test("a wage alone on an agreement entry is refused with the agreement to repeat, so a raise can't drop its supplements", () => {
    const tariff = storedSnapshot("w1", undefined, newPay({ tariff_type_id: "hk_retail", tariff_level: 1 }));
    const on = { date: "2026-11-20", currency: "kr" };
    const message = refused(() => snapshotFields(settings({ hourly_wage: 250 }), tariff, on));
    expect(message).toContain('tariff_type_id "hk_retail"');
    expect(message).toContain("tariff_level 1");
    expect(refused(() => snapshotFields(settings({ hourly_wage: 250, overtime_enabled: true }), tariff, on))).toBe(message);
    // The same call with the agreement keeps its rules, and a custom job takes a wage alone.
    const raised = snapshotFields(settings({ tariff_type_id: "hk_retail", tariff_level: 1, hourly_wage: 250 }), tariff, on);
    expect(raised).toMatchObject({ hourly_wage: 250, wage_level: 1, supplements: tariff.supplements });
    expect(snapshotFields(settings({ hourly_wage: 250 }), newPay({ hourly_wage: 200 }), on).hourly_wage).toBe(250);
  });

  test("set_pay supports removing a dated pay change and refuses removing base pay", () => {
    expect(setPay.parse({ job: "Café", from_date: "2026-12-15", remove: true })).toEqual({
      action: "remove",
      job: "Café",
      from_date: "2026-12-15",
    });
    expect(refused(() => setPay.parse({ job: "Café", remove: true }))).toContain("from_date is required");
  });

  test("jobView returns flat current_pay and consistent pay_history with supplement arrays", () => {
    const tariffFields = newPay({ tariff_type_id: "hk_retail", tariff_level: 1 });
    const customFields = newPay({ hourly_wage: 250 });
    const view = jobView(
      { id: JOB, name: "Café", currency: "kr", is_default: true },
      [
        storedSnapshot("w3", "2027-01-01", customFields),
        storedSnapshot("w1", undefined, tariffFields),
        storedSnapshot("w2", "2026-12-15", customFields),
      ],
      { today: "2026-12-20", includePayHistory: true },
    );
    expect(view.current_pay?.hourly_wage).toBe(250);
    expect(view.pay_history!.map((p) => [p.from_date, p.until_date])).toEqual([
      [null, "2026-12-15"],
      ["2026-12-15", "2027-01-01"],
      ["2027-01-01", null],
    ]);
    // Supplements are always an array in pay_history, never a polymorphic string.
    expect(Array.isArray(view.pay_history![0]!.supplements)).toBe(true);
    expect(view.pay_history![0]!.supplement_rules_count).toBeGreaterThan(0);
  });
});

describe("jobs", () => {
  test("the assistant sees only payday changes that change the payday", () => {
    const view = jobView(
      {
        id: JOB,
        name: "Café",
        currency: "kr",
        is_default: true,
        payroll_day: 20,
        payday_history: [
          { until: "2026-08-31", payroll_day: 10 },
          { until: "2026-09-30", payroll_day: 10 },
          { until: "2026-10-31", payroll_day: 20 },
        ],
      },
      [],
      { today: "2026-12-20" },
    );
    expect(view.earlier_paydays).toEqual([{ payroll_day: 10, for_periods_ending_by: "2026-09-30" }]);
  });

  const active = [
    { id: "a", is_default: true, sort_order: 0 },
    { id: "b", is_default: false, sort_order: 3 },
  ];

  test("archiving refuses the default job and the only active job", () => {
    expect(archiveRefusal(active[0]!, active)).toContain("default job");
    expect(archiveRefusal(active[1]!, [active[1]!])).toContain("only active job");
    expect(archiveRefusal(active[1]!, active)).toBeNull();
  });

  test("a new job goes last, and the first job becomes the default", () => {
    expect(placement(active)).toEqual({ sortOrder: 4, isDefault: false });
    expect(placement([])).toEqual({ sortOrder: 0, isDefault: true });
  });

  test("a calendar month is stored as no pay period, as the app stores it", () => {
    const parsed = (pay_period: unknown) => {
      const res = saveJob.parse({ id: JOB, pay_period });
      if (res.mode !== "update") throw new Error("expected update");
      return res.pay_period;
    };
    expect(parsed({ type: "calendar_month" })).toBeNull();
    expect(parsed({ type: "monthly", start_day: 1, payout_month_offset: 1 })).toBeNull();
    expect(parsed({ type: "monthly", start_day: 16, payout_month_offset: 0 })).toEqual({ type: "monthly", startDay: 16, payoutMonthOffset: 0 });
    expect(parsed({ type: "biweekly", period_end: "2026-11-29", payout_delay_days: 5 })).toEqual({
      type: "biweekly",
      anchorEnd: "2026-11-29",
      payoutDelayDays: 5,
    });
    expect(refused(() => parsed({ type: "monthly", start_day: 29, payout_month_offset: 0 }))).toContain("start_day");
  });

  test("a stored pay period the app can't read shows as a calendar month, as the app treats it", () => {
    expect(payPeriodView({ type: "monthly", startDay: "5", payoutMonthOffset: 1 })).toEqual({ type: "calendar_month" });
    expect(payPeriodView(undefined)).toEqual({ type: "calendar_month" });
  });

  test("a color outside the app's palette is refused", () => {
    expect(refused(() => saveJob.parse({ name: "Bar", color: "#123456", hourly_wage: 200 }))).toContain("color");
    expect(saveJob.parse({ name: " Bar ", color: "#22c55e", hourly_wage: 200 })).toMatchObject({
      mode: "create",
      name: "Bar",
      color: "#22C55E",
    });
  });

  test("make_default can't be combined with archiving, and pay fields on update redirect to set_pay", () => {
    expect(refused(() => saveJob.parse({ id: JOB, make_default: true, archived: true }))).toContain("archived");
    expect(refused(() => saveJob.parse({ id: JOB, hourly_wage: 250 }))).toContain("set_pay");
  });
});

test("the committed MCP contract fixture is what the builders produce", async () => {
  // Rewrite it with: bun backend/scripts/mcp-contract-fixture.ts
  expect(await Bun.file(FIXTURE_PATH).json()).toEqual(buildFixture());
});

describe("changing one part of existing pay", () => {
  const stored = (fields: Partial<StoredSnapshot>): StoredSnapshot => ({
    hourly_wage: 20,
    supplements: { rules: [] },
    overtime: { enabled: false, retainSupplements: false, rules: [], weeklyThresholdHours: 40 },
    ...fields,
  });

  test("turning tax on leaves the break deduction the user had", () => {
    const noDeduction = stored({ break_enabled: true, break_method: "none" });
    const fields = snapshotFields(settings({ tax_percent: 30 }), noDeduction, { date: "2026-12-01", currency: "kr" });
    expect(fields.break_method).toBe("none");
    expect(fields.tax_percentage).toBe(30);
  });

  test("pay in another currency keeps breaks on when the stored pay never said", () => {
    const fields = snapshotFields(settings({ tax_enabled: false }), stored({}), { date: "2026-12-01", currency: "$" });
    expect(fields.break_enabled).toBe(true);
  });

  test("switching breaks on replaces a stored 'none' method, as the pay editor does", () => {
    const fields = snapshotFields(settings({ break_enabled: true }), stored({ break_enabled: false, break_method: "none" }), {
      date: "2026-12-01",
      currency: "kr",
    });
    expect(fields.break_method).toBe("proportional");
  });
});

describe("local supplements that stack on an agreement supplement", () => {
  const evening = { days: [1, 2, 3, 4, 5], from: "19:00", to: "20:00", amount: 30 };
  const stacking = () => newPay({ tariff_type_id: "hk_retail", tariff_level: 1, local_supplements: [{ ...evening, adds_on_top: true }], break_enabled: false });
  const rulesOf = (fields: ReturnType<typeof newPay>) => (fields.supplements as { rules: SupplementRule[] }).rules;

  test("one warning names the local rule and the agreement rule it adds to", () => {
    const warnings = stackingWarnings(rulesOf(stacking()));
    expect(warnings).toEqual([
      "Your own supplement (Mon, Tue, Wed, Thu, Fri 19:00-20:00, 30 kr/h) is paid on top of the agreement's supplement for the same hours " +
        "(Mon, Tue, Wed, Thu, Fri 18:00-21:00, 22 kr/h; certain dates 00:00-24:00, 115 kr/h; certain dates 13:15-24:00, 100%). Both are paid, so check that your employer pays both.",
    ]);
  });

  test("a local rule that competes with the agreement's, or lies elsewhere, gives none", () => {
    expect(stackingWarnings(rulesOf(newPay({ tariff_type_id: "hk_retail", tariff_level: 1, local_supplements: [evening] })))).toEqual([]);
    const night = { days: [1, 2, 3, 4, 5], from: "00:00", to: "06:00", amount: 110, adds_on_top: true };
    // Retail pays whole red days, which a night rule meets. Butikkoverenskomsten pays nothing at night.
    expect(stackingWarnings(rulesOf(newPay({ tariff_type_id: "butikk_nho", tariff_level: 1, local_supplements: [night] })))).toEqual([]);
  });

  test("the pay view in the overview lists them, and a view without any has no warnings key", () => {
    const view = paySnapshotView({ ...storedSnapshot("w1", undefined, stacking()), id: "w1" }, { includeSupplements: false });
    expect(view.warnings).toHaveLength(1);
    const plain = paySnapshotView(
      { ...storedSnapshot("w2", undefined, newPay({ tariff_type_id: "hk_retail", tariff_level: 1 })), id: "w2" },
      { includeSupplements: false },
    );
    expect("warnings" in plain).toBe(false);
  });

  test("the warnings are not on the rules, which a read then write sends back", () => {
    const view = paySnapshotView({ ...storedSnapshot("w1", undefined, stacking()), id: "w1" }, { includeSupplements: true });
    expect(view.local_supplements).toEqual([{ ...evening, adds_on_top: true }]);
    expect(view.supplements?.some((rule) => "warnings" in rule)).toBe(false);
  });

  test("set_pay returns them for the saved entry", async () => {
    const t = convexTest(schema, modules);
    await t.run(async (ctx) => {
      const now = "2026-12-15T00:00:00.000Z";
      await ctx.db.insert("users", { id: USER, created_at: now, revision: 1 });
      await ctx.db.insert("jobs", {
        id: JOB,
        user_id: USER,
        name: "Shop",
        is_default: true,
        sort_order: 0,
        currency: "kr",
        created_at: now,
        updated_at: now,
        revision: 1,
      });
    });
    const run = (args: Record<string, unknown>) => {
      const parsed = setPay.parse({ job: JOB, ...args });
      if (parsed.action !== "set") throw new Error("expected set");
      setSystemTime(TODAY);
      return t.mutation(internal.mcpPay.setPay, { user_id: USER, job: JOB, settings: parsed.settings });
    };
    const first = await run({ tariff_type_id: "hk_retail", tariff_level: 1, local_supplements: [evening] });
    expect(first.warnings).toBeUndefined();
    const stacked = await run({ local_supplements: [{ ...evening, adds_on_top: true }] });
    expect(stacked.warnings).toHaveLength(1);
    expect(stacked.job.current_pay?.warnings).toEqual(stacked.warnings);
    const cleared = await run({ local_supplements: [] });
    expect(cleared.warnings).toBeUndefined();
  });
});
