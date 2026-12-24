import { afterEach, describe, expect, test } from "bun:test";
import { convexTest } from "convex-test";
import { api, internal } from "../convex/_generated/api";
import { correctedVersion, upkeepAgreement, upkeepEntry } from "../convex/lib/agreementUpkeep";
import { tariffCatalogue } from "../convex/lib/tariffCatalogue";
import { supersededDefinitions, withVerifiedDailyLimit } from "../convex/lib/tariffCatalogue/history";
import { applyWeeklyOvertime, computeShift } from "../convex/lib/shared/payroll/calc";
import type { OvertimeConfig, ShiftRow, SupplementRule, WageSnapshot } from "../convex/lib/shared/payroll/types";
import schema from "../convex/schema";

const version = (id: string) => tariffCatalogue.find((entry) => entry.type.id === id)!.version;
const retail = version("hk_retail");
const handel = version("handel_nho");
const retailOvertime = retail.overtime as OvertimeConfig;
const { dailyThresholdHours: _daily, dailyThresholdFrom: _from, ...retailWithoutDaily } = retailOvertime;
/** The rules without retail's holiday rules, which older copies don't have. */
const undated = <R extends { dates?: string[] | null }>(rules: R[]) => rules.filter((rule) => rule.dates == null);
/** Retail's overtime rates until 22 December 2026: 100% at night, on Sundays and on holidays, 50% otherwise. */
const standardRules = supersededDefinitions.find((d) => d.tariff_type_id === "hk_retail")!.overtime!.rules;

// What the 2026-06-29 migration saved on HK entries before the catalogue: Sunday overtime also
// marked as applying on holidays, and no retainSupplements key.
const legacyRetailOvertime = {
  enabled: true,
  weeklyThresholdHours: 37.5,
  rules: standardRules.map((rule) => (rule.days.length === 1 && rule.days[0] === 7 ? { ...rule, appliesOnHolidays: true } : rule)),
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

  test("gives an entry its agreement period's overtime when pay setup saved it switched off", () => {
    // What every build before 3.5.0 saved when someone finished pay setup on a job without pay.
    const setupDefault = { enabled: false, weeklyThresholdHours: 40, rules: [], retainSupplements: false };
    const current = upkeepEntry({ overtime: setupDefault, supplements: { rules: [...retail.supplements.rules, nightRule] } }, retailAgreement);
    expect(current.overtime).toBe("restored");
    expect(current.set).toEqual({ overtime: { ...retailOvertime, followsAgreement: true } });

    const earlierSupplements = { rules: retail.supplements.rules.map((rule) => ({ ...rule, rate: rule.rate! - 2 })) };
    const withEarlierPeriod = upkeepAgreement(retail, [{ effective_date: "2024-04-01", overtime: legacyRetailOvertime, supplements: earlierSupplements }]);
    const earlier = upkeepEntry({ overtime: setupDefault, supplements: earlierSupplements }, withEarlierPeriod);
    expect(earlier.set.overtime).toEqual({ ...legacyRetailOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", followsAgreement: true });
    expect(upkeepEntry({ overtime: earlier.set.overtime, supplements: earlierSupplements }, withEarlierPeriod).set).toEqual({});

    // Overtime the user switched off, and an entry whose rules match no period, stay as they are.
    expect(upkeepEntry({ overtime: { ...setupDefault, followsAgreement: false }, supplements: retail.supplements }, retailAgreement).set).toEqual({});
    const unknown = upkeepEntry({ overtime: setupDefault, supplements: { rules: [{ ...nightRule, origin: undefined }] } }, retailAgreement);
    expect(unknown.overtime).toBe("unrecognised");
    expect(unknown.set).not.toHaveProperty("overtime");

    // Where the agreement's week is 40 hours, switching overtime off in 2.7.0 saved the same copy.
    const bygg = version("bygg_allmenngjort");
    const switchedOff = upkeepEntry({ overtime: setupDefault, supplements: bygg.supplements }, upkeepAgreement(bygg, []));
    expect(switchedOff.overtime).toBe("unrecognised");
    expect(switchedOff.set).toEqual({});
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
const OTHER = "00000000-0000-4000-8000-000000000009";
const SHOP = "00000000-0000-4000-8000-000000000002";
const CAFE = "00000000-0000-4000-8000-000000000003";
const OTHER_SHOP = "00000000-0000-4000-8000-000000000004";
const BASE = "00000000-0000-4000-8000-000000000031";
const FEBRUARY = "00000000-0000-4000-8000-000000000032";
const JUNE = "00000000-0000-4000-8000-000000000033";
const OWN = "00000000-0000-4000-8000-000000000034";
const CUSTOM = "00000000-0000-4000-8000-000000000035";
const OTHERS = "00000000-0000-4000-8000-000000000036";
const now = "2026-12-15T00:00:00.000Z";

// Supplements before the 2024 increase, as the legacy tariff_versions row holds them.
const legacySupplements = { rules: undated(retail.supplements.rules).map((rule) => ({ ...rule, rate: rule.rate! - 2 })) };

// Copies saved before retail's holiday rules: what the November catalogue shipped, and the
// database's June 2026 version, whose overtime the 2024 version shares.
const novemberOvertime = { ...retailOvertime, rules: standardRules };
const juneOvertime = legacyRetailOvertime;
const plainSupplements = { rules: undated(retail.supplements.rules) };
const daily = { dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01" };

describe("retail's holiday rules", () => {
  const june = { effective_date: "2026-06-01", rates: { "1": 195.04 }, overtime: juneOvertime, supplements: plainSupplements };
  const earlier = { effective_date: "2024-04-01", rates: { "1": 190 }, overtime: juneOvertime, supplements: legacySupplements };
  const agreement = upkeepAgreement(retail, [june, earlier]);

  test("reach every copy of the 2026 version and keep local rules", () => {
    for (const overtime of [
      novemberOvertime,
      { ...novemberOvertime, followsAgreement: true },
      juneOvertime,
      // What an earlier upkeep run made of a June copy.
      { ...juneOvertime, ...daily, followsAgreement: true },
    ]) {
      const entry = { overtime, supplements: { rules: [...plainSupplements.rules, nightRule] } };
      const { set } = upkeepEntry(entry, agreement);
      expect(set.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
      expect(set.supplements).toEqual({ rules: [...retail.supplements.rules, nightRule] });
      expect(upkeepEntry(set, agreement).set).toEqual({});
    }
  });

  test("leave an earlier period's copy as it is", () => {
    const old = { overtime: { ...juneOvertime, ...daily, followsAgreement: true }, supplements: legacySupplements };
    expect(upkeepEntry(old, agreement)).toMatchObject({ overtime: "current", supplements: "earlier_period", set: {} });
    const own = { overtime: { ...juneOvertime, weeklyThresholdHours: 35, followsAgreement: false }, supplements: legacySupplements };
    expect(upkeepEntry(own, agreement)).toMatchObject({ overtime: "user", set: {} });
  });

  const eveRule = retailOvertime.rules.find((rule) => rule.dates != null)!;
  const ownPercent = novemberOvertime.rules.map((rule) => (rule.percent === 50 ? { ...rule, percent: 60 } : rule));

  test("join overtime the user set, whose limits and percentages stay", () => {
    for (const own of [
      { ...novemberOvertime, dailyThresholdHours: 7, followsAgreement: false },
      { ...novemberOvertime, rules: ownPercent, followsAgreement: false },
      // Saved by a build that writes no marker.
      { ...juneOvertime, weeklyThresholdHours: 35 },
    ]) {
      const first = upkeepEntry({ overtime: own, supplements: plainSupplements }, agreement).set;
      expect(first.overtime).toEqual({ ...own, rules: [...own.rules, eveRule] } as OvertimeConfig);
      expect(upkeepEntry(first, agreement).set).toEqual({});
    }
  });

  test("stay out of overtime that is off, keeps supplements, or belongs to pay the user set", () => {
    const own = { ...novemberOvertime, weeklyThresholdHours: 35, followsAgreement: false };
    for (const overtime of [{ ...own, enabled: false }, { ...own, retainSupplements: true }]) {
      expect(upkeepEntry({ overtime, supplements: plainSupplements }, agreement).set.overtime).toBeUndefined();
    }
    const supplements = { rules: [{ days: [7], from: "00:00", to: "24:00", rate: 90 }] };
    expect(upkeepEntry({ overtime: own, supplements }, agreement).set).toEqual({});
  });

  test("an overtime hour after 13:15 on an eve pays at least an ordinary one, with the user's own limits", () => {
    const wage = 200;
    const lastHour = (overtime: OvertimeConfig, from: string, to: string) => {
      const entry = upkeepEntry({ overtime, supplements: plainSupplements }, agreement).set;
      const snapshot = {
        id: "wage", user_id: "user", job_id: "job", from_date: null, hourly_wage: wage, wage_level: 1, tariff_type_id: "hk_retail",
        supplements: entry.supplements!, overtime: entry.overtime!, tax_enabled: false, tax_percentage: 0,
        break_enabled: false, break_method: "none", break_threshold_hours: 0, break_deduction_minutes: 0,
      } as WageSnapshot;
      const shift = { id: "shift", user_id: "user", job_id: "job", shift_date: "2026-12-24", start_time: from, end_time: to } as ShiftRow;
      const [priced] = applyWeeklyOvertime([{ ...shift, computed: computeShift(shift, {}, [], snapshot) }], {
        snapshotForShift: () => snapshot, effectiveJobIdForShift: () => "job",
      });
      return priced!.computed.wagePeriods.at(-1)!.totalRate;
    };
    const own = { ...novemberOvertime, dailyThresholdHours: 6, followsAgreement: false };
    expect(lastHour(own, "10:00", "15:00")).toBe(2 * wage);
    expect(lastHour(own, "08:00", "16:00")).toBe(2 * wage);
    expect(lastHour({ ...own, rules: ownPercent }, "08:00", "16:00")).toBe(2 * wage);
  });

  test("are in the June version the editors compare with, and not in the 2024 one", () => {
    expect(correctedVersion(june, retail)).toEqual({ ...june, overtime: retailOvertime, supplements: retail.supplements });
    expect(correctedVersion(earlier, retail)).toEqual({ ...earlier, overtime: { ...juneOvertime, ...daily } });
  });
});

type T = ReturnType<typeof convexTest>;

// HK–Virke's 100% from 13:00 on Saturdays and the days before a helligdag, in retail and kiosks,
// Riksavtalen's overtime by the clock on Sundays and holidays, and Handel's and cleaning's 50% on
// 30 April and 16 May.
describe("the overtime definitions replaced on 24 December 2026", () => {
  const cases = supersededDefinitions
    .filter((d) => d.replaced_on === "2026-12-24")
    .map((d) => ({ id: d.tariff_type_id, current: version(d.tariff_type_id), before: d.overtime!, agreement: upkeepAgreement(version(d.tariff_type_id), []) }));

  test("are HK retail, the kiosks, Riksavtalen, Handel and cleaning", () => {
    expect(cases.map(({ id }) => id).sort()).toEqual([
      "cleaning_nho_336", "cleaning_nho_355", "cleaning_nho_375", "cleaning_nho_apprentice",
      "cleaning_virke_336", "cleaning_virke_355", "cleaning_virke_375", "cleaning_virke_apprentice",
      "handel_nho", "hk_kiosk", "hk_kiosk_355", "hk_retail",
      "riksavtalen_guard_355", "riksavtalen_guard_375", "riksavtalen_hotel", "riksavtalen_manual_355", "riksavtalen_manual_375", "riksavtalen_other_355",
    ]);
  });

  test("reach every copy of the definition they replace", () => {
    for (const { id, current, before, agreement } of cases) {
      const { dailyThresholdHours: _hours, dailyThresholdFrom: _start, ...withoutDaily } = before;
      for (const overtime of [before, { ...before, followsAgreement: true }, withoutDaily]) {
        const { set } = upkeepEntry({ overtime, supplements: current.supplements }, agreement);
        expect([id, set]).toEqual([id, { overtime: { ...(current.overtime as OvertimeConfig), followsAgreement: true } }]);
        expect(upkeepEntry({ ...set, supplements: current.supplements }, agreement).set).toEqual({});
      }
    }
  });

  test("stay out of overtime the user set", () => {
    for (const { id, current, before, agreement } of cases) {
      for (const overtime of [
        { ...before, followsAgreement: false },
        { ...before, weeklyThresholdHours: 35, followsAgreement: false },
        // Saved by a build that writes no marker.
        { ...before, weeklyThresholdHours: 35 },
      ]) {
        expect([id, upkeepEntry({ overtime, supplements: current.supplements }, agreement).set]).toEqual([id, {}]);
      }
    }
  });
});

function setUsers(value: string | undefined) {
  if (value === undefined) delete process.env.AGREEMENT_UPKEEP_USERS;
  else process.env.AGREEMENT_UPKEEP_USERS = value;
}

const snapshot = (id: string, user: string, job: string, fields: Record<string, unknown>) => ({
  id,
  user_id: user,
  job_id: job,
  hourly_wage: 230.5,
  supplements: { rules: [] },
  overtime: { enabled: false, weeklyThresholdHours: 40, rules: [] },
  updated_at: now,
  revision: 1,
  ...fields,
});

/** Two users' jobs: entries from each agreement period, the user's own overtime, custom pay and back pay. */
async function seed() {
  const t = convexTest(schema, modules);
  await t.run(async (ctx) => {
    for (const [id, clerk] of [[USER, "user_a"], [OTHER, "user_b"]]) {
      await ctx.db.insert("users", { id, clerk_user_id: clerk, created_at: now, revision: 1 });
    }
    for (const [id, user, name] of [[SHOP, USER, "Shop"], [CAFE, USER, "Café"], [OTHER_SHOP, OTHER, "Shop"]]) {
      await ctx.db.insert("jobs", { id, user_id: user, name, is_default: id !== CAFE, sort_order: 0, currency: "kr", created_at: now, updated_at: now, revision: 1 });
    }
    await ctx.db.insert("tariff_versions", {
      id: "00000000-0000-4000-8000-000000000010",
      tariff_type_id: "hk_retail",
      effective_date: "2024-04-01",
      rates: { "1": 200 },
      supplements: legacySupplements,
      overtime: legacyRetailOvertime,
    });
    const agreement = { tariff_type_id: "hk_retail", wage_level: 1 };
    // The shop's base entry from the database era, February at the old wage with a local night rule,
    // June from the first catalogue, and September where the user switched the daily limit off.
    await ctx.db.insert("wage_snapshots", snapshot(BASE, USER, SHOP, { ...agreement, hourly_wage: 190, overtime: legacyRetailOvertime, supplements: legacySupplements }));
    await ctx.db.insert("wage_snapshots", snapshot(FEBRUARY, USER, SHOP, {
      ...agreement, from_date: "2026-02-01", hourly_wage: 195.04, overtime: legacyRetailOvertime,
      supplements: { rules: [...legacySupplements.rules, nightRule] },
    }));
    await ctx.db.insert("wage_snapshots", snapshot(JUNE, USER, SHOP, {
      ...agreement, from_date: "2026-06-01", overtime: retailWithoutDaily, supplements: { rules: [...retail.supplements.rules, nightRule] },
    }));
    await ctx.db.insert("wage_snapshots", snapshot(OWN, USER, SHOP, {
      ...agreement, from_date: "2026-09-01", overtime: { ...retailWithoutDaily, followsAgreement: false }, supplements: retail.supplements,
    }));
    await ctx.db.insert("wage_snapshots", snapshot(CUSTOM, USER, CAFE, {}));
    await ctx.db.insert("wage_snapshots", snapshot(OTHERS, OTHER, OTHER_SHOP, { ...agreement, overtime: retailWithoutDaily, supplements: retail.supplements }));
    // The HK–Virke 2026 back pay for February to May, paid in June.
    await ctx.db.insert("payroll_adjustments", {
      id: "00000000-0000-4000-8000-000000000040",
      user_id: USER,
      job_id: SHOP,
      amount: 1840.5,
      currency: "kr",
      category: "retro_pay",
      tax_treatment: "gross_taxable",
      description: "hk_virke_2026_backpay",
      earned_from_date: "2026-02-01",
      earned_to_date: "2026-05-31",
      payout_date: "2026-06-12",
      created_at: now,
      updated_at: now,
      revision: 1,
    });
  });
  return t;
}

const state = (t: T) =>
  t.run(async (ctx) => ({
    snapshots: Object.fromEntries((await ctx.db.query("wage_snapshots").collect()).map(({ _id, _creationTime, ...row }) => [row.id, row])),
    adjustments: (await ctx.db.query("payroll_adjustments").collect()).map(({ _id, _creationTime, ...row }) => row),
  }));

/** Runs `fn` with the scheduler held, so a page's follow-up waits for the test to run it. */
async function holdingScheduled<R>(fn: () => Promise<R>): Promise<R> {
  const real = globalThis.setTimeout;
  globalThis.setTimeout = (() => 0) as unknown as typeof setTimeout;
  try {
    return await fn();
  } finally {
    globalThis.setTimeout = real;
  }
}

const scheduledPages = async (t: T) =>
  (await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect()))
    .filter((s) => s.name.includes("agreementUpkeep") && s.state.kind === "pending")
    .map((s) => s.args[0] as { cursor: string });

describe("the nightly run", () => {
  afterEach(() => setUsers(undefined));

  test("writes nothing until switched on, then only for the users it names", async () => {
    const t = await seed();
    const before = await state(t);
    expect(await t.mutation(internal.agreementUpkeep.run, {})).toEqual({ off: true });
    expect(await state(t)).toEqual(before);

    // The preview covers every user and writes nothing.
    const preview = await t.action(internal.agreementUpkeep.preview, {});
    expect(preview.writes.map((w) => w.id).sort()).toEqual([BASE, FEBRUARY, JUNE, OTHERS]);
    expect(preview.counts.hk_retail).toMatchObject({ overtime_user: 1, supplements_earlier_period: 2 });
    expect(preview.unrecognised).toEqual([]);
    expect(await state(t)).toEqual(before);

    setUsers(` ${USER.toUpperCase()} `);
    const mine = await t.mutation(internal.agreementUpkeep.run, {});
    expect(mine).toMatchObject({ changed: [BASE, FEBRUARY, JUNE], failed: [], held: 1, done: true });
    const after = await state(t);
    expect(after.snapshots[OTHERS]).toEqual(before.snapshots[OTHERS]);

    setUsers("all");
    expect(await t.mutation(internal.agreementUpkeep.run, {})).toMatchObject({ changed: [OTHERS], held: 0 });
    expect(await t.mutation(internal.agreementUpkeep.run, {})).toMatchObject({ changed: [], failed: [], held: 0 });
  });

  test("keeps wages, dates, local rules, the user's own overtime and back pay", async () => {
    const t = await seed();
    const before = await state(t);
    setUsers("all");
    await t.mutation(internal.agreementUpkeep.run, {});
    const after = await state(t);

    expect(Object.keys(after.snapshots).sort()).toEqual(Object.keys(before.snapshots).sort());
    expect(after.adjustments).toEqual(before.adjustments);
    for (const [id, row] of Object.entries(after.snapshots)) {
      const { overtime: _o, supplements: _s, revision: _r, updated_at: _u, ...facts } = row;
      const { overtime: _bo, supplements: _bs, revision: _br, updated_at: _bu, ...was } = before.snapshots[id]!;
      expect(facts).toEqual(was);
    }
    // An earlier period keeps its supplement rates, so the back pay isn't counted again.
    expect(after.snapshots[BASE]!.supplements).toEqual(legacySupplements);
    expect(after.snapshots[FEBRUARY]!.supplements).toEqual({ rules: [...legacySupplements.rules, nightRule] });
    expect(after.snapshots[FEBRUARY]!.overtime).toEqual({ ...legacyRetailOvertime, dailyThresholdHours: 9, dailyThresholdFrom: "2016-04-01", followsAgreement: true });
    expect(after.snapshots[JUNE]!.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
    expect(after.snapshots[JUNE]!.supplements).toEqual({ rules: [...retail.supplements.rules, nightRule] });
    expect(after.snapshots[OWN]).toEqual(before.snapshots[OWN]);
    expect(after.snapshots[CUSTOM]).toEqual(before.snapshots[CUSTOM]);
  });

  test("an edit from a device that read the entry before the run doesn't undo the correction", async () => {
    const t = await seed();
    const device = t.withIdentity({ subject: "user_a", sid: "sess_a" });
    const read = (await state(t)).snapshots[JUNE]!;
    setUsers("all");
    await t.mutation(internal.agreementUpkeep.run, {});
    const corrected = (await state(t)).snapshots[JUNE]!;

    // The device's write names the revision it read, so it comes back as a conflict.
    const edit = { id: JUNE, expected_user_id: USER, set: { hourly_wage: 240 }, payroll_revision: "2026-12" };
    expect(await device.mutation(api.wageSnapshots.update, { ...edit, expected_revision: read.revision })).toMatchObject({ status: "conflict" });
    expect((await state(t)).snapshots[JUNE]).toEqual(corrected);
    // It sends only the field the user changed again, on top of the corrected entry.
    expect(await device.mutation(api.wageSnapshots.update, { ...edit, expected_revision: corrected.revision })).toMatchObject({ status: "ok" });
    const edited = (await state(t)).snapshots[JUNE]!;
    expect(edited.hourly_wage).toBe(240);
    expect(edited.overtime).toEqual(corrected.overtime);

    // Switching the daily limit off afterwards makes the overtime the user's, and the next run keeps it.
    const off = { ...retailWithoutDaily, followsAgreement: false };
    await device.mutation(api.wageSnapshots.update, { ...edit, set: { overtime: off }, expected_revision: edited.revision });
    expect(await t.mutation(internal.agreementUpkeep.run, {})).toMatchObject({ changed: [] });
    expect((await state(t)).snapshots[JUNE]!.overtime).toEqual(off);
  });

  test("who owns the overtime decides what the run does, whatever its values", async () => {
    const t = await seed();
    const device = t.withIdentity({ subject: "user_a", sid: "sess_a" });
    setUsers("all");
    await t.mutation(internal.agreementUpkeep.run, {});
    // The agreement's 9 hours, saved before the catalogue gave the limit its start day.
    const nine = { ...retailWithoutDaily, dailyThresholdHours: 9 };
    const save = async (followsAgreement: boolean) => {
      const { revision } = (await state(t)).snapshots[JUNE]!;
      const set = { overtime: { ...nine, followsAgreement } };
      expect(await device.mutation(api.wageSnapshots.update, { id: JUNE, expected_user_id: USER, expected_revision: revision, set, payroll_revision: "2026-12" })).toMatchObject({ status: "ok" });
      expect((await state(t)).snapshots[JUNE]!.overtime).toEqual(set.overtime);
    };
    await save(false);
    expect(await t.mutation(internal.agreementUpkeep.run, {})).toMatchObject({ changed: [] });
    // Update from the agreement changes only the owner, and the next run brings the values up to date.
    await save(true);
    expect(await t.mutation(internal.agreementUpkeep.run, {})).toMatchObject({ changed: [JUNE] });
    expect((await state(t)).snapshots[JUNE]!.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
  });

  test("restores the agreement's rules an older build saved without them", async () => {
    const t = await seed();
    const older = t.withIdentity({ subject: "user_b", sid: "sess_b" });
    setUsers("all");
    await t.mutation(internal.agreementUpkeep.run, {});
    // The older build still reads the corrected entry, which it doesn't need to understand.
    const [row] = (await older.query(api.wageSnapshots.list, { payroll_revision: "2026-11" }))!;
    expect(row!.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
    // It drops the keys it doesn't know when it saves the overtime it showed.
    const saved = await older.mutation(api.wageSnapshots.update, {
      id: OTHERS,
      expected_revision: row!.revision,
      expected_user_id: OTHER,
      set: { overtime: retailWithoutDaily, hourly_wage: 235 },
      payroll_revision: "2026-11",
    });
    expect(saved).toMatchObject({ status: "ok" });

    expect(await t.mutation(internal.agreementUpkeep.run, {})).toMatchObject({ changed: [OTHERS] });
    const restored = (await state(t)).snapshots[OTHERS]!;
    expect(restored.overtime).toEqual({ ...retailOvertime, followsAgreement: true });
    expect(restored.hourly_wage).toBe(235);
  });

  test("a corrected retail entry still reaches a build that sends no payroll revision, without the holiday rules", async () => {
    const t = await seed();
    const device = t.withIdentity({ subject: "user_b", sid: "sess_b" });
    const pulled = async (payroll_revision?: string) =>
      (await device.query(api.sync.pull, { table: "wage_snapshots", after: 0, payroll_revision })).rows.map((row) => [row.id, (row as { supplements?: unknown }).supplements]);
    await t.run(async (ctx) => {
      const row = (await ctx.db.query("wage_snapshots").withIndex("by_uuid", (q) => q.eq("id", OTHERS)).unique())!;
      await ctx.db.patch(row._id, { overtime: { ...novemberOvertime, followsAgreement: true }, supplements: plainSupplements });
    });
    expect(await pulled()).toEqual([[OTHERS, plainSupplements]]);
    setUsers("all");
    await t.mutation(internal.agreementUpkeep.run, {});
    expect((await state(t)).snapshots[OTHERS]!.supplements).toEqual(retail.supplements);
    expect(await pulled()).toEqual([[OTHERS, plainSupplements]]);
    expect(await pulled("2026-11")).toEqual([[OTHERS, retail.supplements]]);
  });

  test("a rerun finishes a run that stopped partway, and two runs at once write each entry once", async () => {
    const t = await seed();
    const job = "00000000-0000-4000-8000-000000000005";
    const stale = Array.from({ length: 120 }, (_, i) => `00000000-0000-4000-8000-${String(100000000000 + i)}`);
    await t.run(async (ctx) => {
      await ctx.db.insert("jobs", { id: job, user_id: USER, name: "Kiosk", is_default: false, sort_order: 1, currency: "kr", created_at: now, updated_at: now, revision: 1 });
      for (const [i, id] of stale.entries()) {
        const from = new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10);
        // The last two share a date, which the write checks refuse.
        const fromDate = i === stale.length - 1 ? new Date(Date.UTC(2020, 0, i)).toISOString().slice(0, 10) : from;
        await ctx.db.insert("wage_snapshots", snapshot(id, USER, job, { tariff_type_id: "hk_retail", wage_level: 1, from_date: fromDate, overtime: retailWithoutDaily, supplements: retail.supplements }));
      }
    });
    setUsers("all");

    // The first page is written, and the run stops before its next page.
    const first = await holdingScheduled(() => t.mutation(internal.agreementUpkeep.run, {}));
    expect(first).toMatchObject({ done: false, failed: [] });
    const [stopped] = await scheduledPages(t);
    expect(stopped).toBeDefined();
    await t.run(async (ctx) => {
      for (const page of await ctx.db.system.query("_scheduled_functions").collect()) await ctx.scheduler.cancel(page._id);
    });

    // The next night starts over. The first page has nothing left, and two chains reach the rest.
    const again = await holdingScheduled(() => t.mutation(internal.agreementUpkeep.run, {}));
    expect(again).toMatchObject({ changed: [], done: false });
    await holdingScheduled(() => t.mutation(internal.agreementUpkeep.run, {}));
    const pages = await scheduledPages(t);
    expect(pages.length).toBe(2);
    const second = await holdingScheduled(() => t.mutation(internal.agreementUpkeep.run, pages[0]!));
    const afterSecond = await state(t);
    const third = await holdingScheduled(() => t.mutation(internal.agreementUpkeep.run, pages[1]!));
    expect(third).toMatchObject({ changed: [], done: true });
    expect(await state(t)).toEqual(afterSecond);

    const changed = [...(first as { changed: string[] }).changed, ...(second as { changed: string[] }).changed];
    const failed = [...(first as { failed: { id: string }[] }).failed, ...(second as { failed: { id: string }[] }).failed].map((f) => f.id);
    const clash = stale.slice(-2);
    expect(failed).toEqual(clash);
    expect(new Set(changed).size).toBe(changed.length);
    expect(changed.sort()).toEqual([BASE, FEBRUARY, JUNE, OTHERS, ...stale.slice(0, -2)].sort());
    // The refused entries keep what they had, and every run lists them until someone resolves the clash.
    for (const id of clash) expect(afterSecond.snapshots[id]!.overtime).toEqual(retailWithoutDaily);
    expect((third as { failed: { id: string }[] }).failed.map((f) => f.id)).toEqual(clash);
  });
});

// The agriculture minimums rose on 22 December 2026, and the catalogue now starts there. An entry
// saved between 6 November and 21 December holds the earlier rate and has no version for its date.
describe("an agriculture entry saved before the 22 December 2026 rates", () => {
  const FARM = "00000000-0000-4000-8000-000000000051";
  const relief = version("agriculture_relief_allmenngjort");
  const saved = snapshot(FARM, USER, SHOP, {
    from_date: "2026-11-20", hourly_wage: 182.8, wage_level: 1, tariff_type_id: "agriculture_relief_allmenngjort",
    supplements: relief.supplements, overtime: relief.overtime,
  });

  test("keeps its wage and rules through the upkeep and a sync, and prices its shifts from them", async () => {
    expect(upkeepEntry(saved, upkeepAgreement(relief, [])).set).toEqual({});

    const t = await seed();
    await t.run((ctx) => ctx.db.insert("wage_snapshots", saved as never));
    const before = (await state(t)).snapshots[FARM];
    setUsers("all");
    await t.mutation(internal.agreementUpkeep.run, {});
    setUsers(undefined);
    expect((await state(t)).snapshots[FARM]).toEqual(before);

    const device = t.withIdentity({ subject: "user_a", sid: "sess_a" });
    for (const payroll_revision of ["2026-11", "2026-12"]) {
      const pulled = await device.query(api.sync.pull, { table: "wage_snapshots", after: 0, payroll_revision });
      expect(pulled.rows.find((row) => row.id === FARM)).toMatchObject({
        from_date: "2026-11-20", hourly_wage: 182.8, wage_level: 1, tariff_type_id: "agriculture_relief_allmenngjort",
        supplements: relief.supplements, overtime: relief.overtime,
      });
    }
    // A device saves a tax change on it, and the wage stays the one the entry was saved with.
    const edit = { id: FARM, expected_user_id: USER, expected_revision: 1, set: { tax_enabled: true, tax_percentage: 20 }, payroll_revision: "2026-12" };
    expect(await device.mutation(api.wageSnapshots.update, edit)).toMatchObject({ status: "ok" });
    expect((await state(t)).snapshots[FARM]).toMatchObject({ hourly_wage: 182.8, supplements: relief.supplements, overtime: relief.overtime });

    // Sunday 22 November, 10:00 to 12:00: two hours at 182.80 plus 25%.
    const wage = { ...saved, tax_enabled: false, tax_percentage: 0, break_enabled: false, break_method: "none", break_threshold_hours: 0, break_deduction_minutes: 0 } as never as WageSnapshot;
    const shift = { id: "shift", user_id: USER, job_id: SHOP, shift_date: "2026-11-22", start_time: "10:00", end_time: "12:00" } as ShiftRow;
    expect(computeShift(shift, {}, [], wage).wagePeriods.map((period) => period.totalRate)).toEqual([228.5]);
  });
});
