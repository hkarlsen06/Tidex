// Ports ios/TidexAppTests/WageChangePlannerTests.swift.
import { describe, expect, test } from "bun:test";
import { CALENDAR_MONTH_PERIOD, type SupplementRule } from "@payroll";
import { applyWrites, laterTaxOverride, planWrites, WageChangePlanError, type PlannerSnapshot, type WageChangeTarget } from "./planner";
import type { PayoutSchedule } from "./schedule";
import { settingsFromRow, snapshotColumns, snapshotOn } from "./settings";
import type { SnapshotSettings } from "./types";

type Snap = PlannerSnapshot & Record<string, unknown>;

function snap(
  id: string,
  o: { fromDate?: string; hourlyWage?: number; taxEnabled?: boolean; taxPercentage?: number } & Partial<Snap> = {},
): Snap {
  const { fromDate, hourlyWage, taxEnabled, taxPercentage, ...rest } = o;
  return {
    id,
    from_date: fromDate,
    hourly_wage: hourlyWage ?? 200,
    supplements: { rules: [] },
    tax_enabled: taxEnabled,
    tax_percentage: taxPercentage,
    ...rest,
  } as Snap;
}

const toRow = (id: string, s: SnapshotSettings): Snap => ({ id, ...snapshotColumns(s) }) as Snap;
const input = (s: Snap) => settingsFromRow(s as never);
const run = (target: WageChangeTarget, settings: SnapshotSettings, snapshots: Snap[]) =>
  applyWrites(planWrites(target, settings, snapshots), snapshots, toRow);
const on = (date: string, snapshots: Snap[]) => {
  const row = snapshotOn(date, snapshots);
  return row === null ? null : { ...input(row), id: row.id, from_date: row.from_date };
};
const startingOn = (date: string): WageChangeTarget => ({ kind: "startingOn", date });
const correcting = (snapshotId: string): WageChangeTarget => ({ kind: "correcting", snapshotId });

const baseline = snap("baseline", { hourlyWage: 200, taxEnabled: true, taxPercentage: 20 });

describe("WageChangePlanner", () => {
  test("a new change copies the entry in effect and changes only the edited section", () => {
    const raise = snap("raise", { fromDate: "2027-01-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 30 });
    const settings = { ...input(baseline), breakDeductionMinutes: 45 };
    const result = run(startingOn("2026-12-01"), settings, [raise, baseline]);

    const december = on("2026-12-15", result)!;
    expect(december.from_date).toBe("2026-12-01");
    expect(december.hourlyWage).toBe(200);
    expect(december.taxPercentage).toBe(20);
    expect(december.breakDeductionMinutes).toBe(45);
    expect(on("2026-11-30", result)!.breakDeductionMinutes).toBe(30);
    expect(result).toHaveLength(3);
  });

  test("a change on a date that already has an entry updates that entry", () => {
    const raise = snap("raise", { fromDate: "2026-12-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 20 });
    const settings = { ...input(raise), taxPercentage: 25 };
    const result = run(startingOn("2026-12-01"), settings, [raise, baseline]);

    expect(result).toHaveLength(2);
    const december = on("2026-12-01", result)!;
    expect(december.id).toBe("raise");
    expect(december.hourlyWage).toBe(250);
    expect(december.taxPercentage).toBe(25);
  });

  test("a tax change is not undone by an already scheduled raise", () => {
    const scheduledRaise = snap("raise", { fromDate: "2027-01-01", hourlyWage: 220, taxEnabled: true, taxPercentage: 20 });
    const settings = { ...input(baseline), taxPercentage: 25 };
    const result = run(startingOn("2026-12-01"), settings, [scheduledRaise, baseline]);

    const afterRaise = on("2027-02-01", result)!;
    expect(afterRaise.hourlyWage).toBe(220);
    expect(afterRaise.taxPercentage).toBe(25);
    expect(on("2026-11-30", result)!.taxPercentage).toBe(20);
  });

  test("turning tax on is carried past entries that only kept an old percentage with tax off", () => {
    const noTax = snap("baseline", { hourlyWage: 200, taxEnabled: false, taxPercentage: 0 });
    const raise = snap("raise", { fromDate: "2027-01-01", hourlyWage: 220, taxEnabled: false, taxPercentage: 25 });
    const settings = { ...input(noTax), taxEnabled: true, taxPercentage: 30 };
    const result = run(startingOn("2026-12-01"), settings, [raise, noTax]);

    const afterRaise = on("2027-02-01", result)!;
    expect(afterRaise.hourlyWage).toBe(220);
    expect(afterRaise.taxPercentage).toBe(30);
  });

  test("carry-forward stops at the first entry that changed that section on purpose", () => {
    const copy = snap("copy", { fromDate: "2027-01-01", hourlyWage: 220, taxEnabled: true, taxPercentage: 20 });
    const newTaxCard = snap("tax-card", { fromDate: "2027-03-01", hourlyWage: 220, taxEnabled: true, taxPercentage: 35 });
    const laterRaise = snap("later", { fromDate: "2027-05-01", hourlyWage: 240, taxEnabled: true, taxPercentage: 20 });
    const snapshots = [laterRaise, newTaxCard, copy, baseline];
    const result = run(startingOn("2026-12-01"), { ...input(baseline), taxPercentage: 25 }, snapshots);

    expect(on("2027-01-15", result)!.taxPercentage).toBe(25);
    expect(on("2027-03-15", result)!.taxPercentage).toBe(35);
    expect(on("2027-05-15", result)!.taxPercentage).toBe(20);
  });

  test("carry-forward tracks each edited section on its own", () => {
    const raise = snap("raise", { fromDate: "2027-01-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 20 });
    const result = run(startingOn("2026-12-01"), { ...input(baseline), hourlyWage: 210, taxPercentage: 25 }, [raise, baseline]);

    const afterRaise = on("2027-01-15", result)!;
    expect(afterRaise.hourlyWage).toBe(250);
    expect(afterRaise.taxPercentage).toBe(25);
  });

  test("correcting an entry carries the fix into later copies only", () => {
    const copy = snap("copy", { fromDate: "2027-01-01", hourlyWage: 200, taxEnabled: true, taxPercentage: 30 });
    const raise = snap("raise", { fromDate: "2027-03-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 30 });
    const snapshots = [raise, copy, baseline];
    const result = run(correcting("baseline"), { ...input(baseline), hourlyWage: 205 }, snapshots);

    expect(result).toHaveLength(3);
    expect(on("2026-06-01", result)!.hourlyWage).toBe(205);
    expect(on("2027-01-15", result)!.hourlyWage).toBe(205);
    expect(on("2027-01-15", result)!.taxPercentage).toBe(30);
    expect(on("2027-03-15", result)!.hourlyWage).toBe(250);
  });

  test("correcting the baseline keeps it undated", () => {
    const settings = { ...input(baseline), fromDate: "2026-05-01", taxEnabled: false };
    const result = run(correcting("baseline"), settings, [baseline]);

    expect(result).toHaveLength(1);
    expect(result[0]!.from_date).toBeUndefined();
    expect(on("2020-01-01", result)!.taxEnabled).toBe(false);
  });

  test("correcting a dated entry can move its start", () => {
    const raise = snap("raise", { fromDate: "2027-01-01", hourlyWage: 250 });
    const result = run(correcting("raise"), { ...input(raise), fromDate: "2027-02-01" }, [raise, baseline]);

    expect(on("2027-01-15", result)!.hourlyWage).toBe(200);
    expect(on("2027-02-01", result)!.hourlyWage).toBe(250);
  });

  test("moving a corrected entry onto another entry's date fails", () => {
    const first = snap("first", { fromDate: "2027-01-01", hourlyWage: 220 });
    const second = snap("second", { fromDate: "2027-03-01", hourlyWage: 240 });
    const attempt = () => planWrites(correcting("second"), { ...input(second), fromDate: "2027-01-01" }, [second, first, baseline]);

    expect(attempt).toThrow(WageChangePlanError);
    try {
      attempt();
    } catch (error) {
      expect((error as WageChangePlanError).code).toBe("dateTaken");
    }
  });

  test("nothing is written when no setting differs", () => {
    const raise = snap("raise", { fromDate: "2027-01-01", hourlyWage: 250 });
    expect(planWrites(startingOn("2026-12-01"), input(baseline), [raise, baseline])).toEqual([]);
    expect(planWrites(correcting("raise"), input(raise), [raise, baseline])).toEqual([]);
  });

  test("a tax change keeps the saved tariff wage and supplements", () => {
    const supplements = { rules: [{ days: [1, 2, 3, 4, 5], from: "18:00", to: "21:00", rate: 11.25 }] };
    const tariffBaseline = snap("tariff", {
      hourlyWage: 184.12,
      wage_level: 1,
      tariff_type_id: "hk_retail",
      supplements,
      taxEnabled: false,
      taxPercentage: 20,
      break_enabled: false,
      break_method: "proportional",
      break_threshold_hours: 5.5,
      break_deduction_minutes: 30,
    } as never);
    const result = run(startingOn("2026-12-01"), { ...input(tariffBaseline), taxEnabled: true }, [tariffBaseline]);

    const december = on("2026-12-01", result)!;
    expect(december.taxEnabled).toBe(true);
    expect(december.hourlyWage).toBe(184.12);
    expect(december.wageLevel).toBe(1);
    expect(december.tariffTypeId).toBe("hk_retail");
    expect(december.supplements).toEqual(supplements as never);
  });

  test("a later entry with its own tax before the first payout overrides a tax change", () => {
    const schedule: PayoutSchedule = { period: CALENDAR_MONTH_PERIOD, periodHistory: [], payrollDay: 15, paydayHistory: [] };
    const ownTax = snap("own-tax", { fromDate: "2026-12-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 30 });
    const sameTax = snap("same-tax", { fromDate: "2026-12-01", hourlyWage: 250, taxEnabled: true, taxPercentage: 20 });
    const settings = { ...input(baseline), taxPercentage: 25 };
    const override = (snapshots: Snap[], from: string) => laterTaxOverride(settings, from, schedule, snapshots)?.start ?? null;

    expect(override([ownTax, baseline], "2026-11-16")).toBe("2026-12-01");
    // An entry with the replaced tax takes the change too.
    expect(override([sameTax, baseline], "2026-11-16")).toBeNull();
    // The entry starts before the change, so it is the one being replaced.
    expect(override([ownTax, baseline], "2026-12-16")).toBeNull();
  });

  test("a raise from a future date leaves earlier shifts on the old rate", () => {
    const result = run(startingOn("2027-01-01"), { ...input(baseline), hourlyWage: 260 }, [baseline]);
    expect(on("2026-12-31", result)!.hourlyWage).toBe(200);
    expect(on("2027-01-01", result)!.hourlyWage).toBe(260);
    expect(on("2027-06-30", result)!.hourlyWage).toBe(260);
  });

  describe("supplements added on top of an agreement", () => {
    const agreement = { days: [6], from: "00:00", to: "24:00", rate: 40 } as SupplementRule;
    const newerAgreement = { ...agreement, rate: 45 } as SupplementRule;
    const night = { days: [1, 2, 3, 4, 5], from: "22:00", to: "24:00", rate: 20, origin: "local" } as SupplementRule;
    const withRules = (id: string, rules: SupplementRule[], fromDate?: string) => snap(id, { fromDate, supplements: { rules } });

    test("a local rule added to one entry reaches a later entry with a newer agreement", () => {
      const first = withRules("first", [agreement]);
      const later = withRules("later", [newerAgreement], "2027-01-01");
      const settings = { ...input(first), supplements: { rules: [agreement, night] } };
      const result = run(correcting("first"), settings, [first, later]);
      expect(on("2026-12-01", result)!.supplements.rules).toEqual([agreement, night]);
      expect(on("2027-01-15", result)!.supplements.rules).toEqual([newerAgreement, night]);
    });

    test("an entry whose local rules differ keeps them", () => {
      const first = withRules("first", [agreement]);
      const later = withRules("later", [newerAgreement, { ...night, rate: 25 } as SupplementRule], "2027-01-01");
      const settings = { ...input(first), supplements: { rules: [agreement, night] } };
      const result = run(correcting("first"), settings, [first, later]);
      expect(on("2026-12-01", result)!.supplements.rules).toEqual([agreement, night]);
      expect(on("2027-01-15", result)!.supplements.rules).toEqual([newerAgreement, { ...night, rate: 25 }]);
    });

    test("an agreement update does not touch the local rules", () => {
      const first = withRules("first", [agreement, night]);
      const settings = { ...input(first), supplements: { rules: [newerAgreement, night] } };
      const [write] = planWrites(correcting("first"), settings, [first]);
      expect(write!.settings.supplements.rules).toEqual([newerAgreement, night]);
    });
  });
});
