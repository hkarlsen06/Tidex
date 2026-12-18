import { describe, expect, test } from "bun:test";
import { computeShiftsForMonth, type OvertimeConfig, type PaySnapshotRow, type PricedShift, type SupplementRule } from "@payroll";
import { shiftBreakdown } from "./breakdown";

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];
const rules: SupplementRule[] = [
  { days: ALL_DAYS, from: "18:00", to: "21:00", rate: 22 },
  { days: ALL_DAYS, from: "21:00", to: "24:00", rate: 45 },
  { days: ALL_DAYS, from: "00:00", to: "24:00", rate: 18.5, stackingGroup: "add-on:top-up", origin: "local" },
];

function priced(pay: Partial<PaySnapshotRow>): PricedShift {
  const [shift] = computeShiftsForMonth(
    {
      settings: { payroll_day: 20 },
      jobs: [{ id: "work", name: "work", currency: "kr", is_default: true, sort_order: 0 }],
      snapshots: [
        { id: "pay", job_id: "work", hourly_wage: 200, supplements: { rules }, tax_enabled: false, break_enabled: false, ...pay },
      ],
      shifts: [{ id: "thu", job_id: "work", shift_date: "2026-11-12", start_time: "16:00", end_time: "24:00" }],
      recurring: [],
    },
    2026,
    11,
    "Europe/Oslo",
  );
  return shift!;
}

const rows = (segments: { fromMin: number; toMin: number; rate: number; hours: number }[]) =>
  segments.map(({ fromMin, toMin, rate, hours }) => [fromMin, toMin, rate, hours]);

describe("shift details breakdown", () => {
  test("supplements that overlap are separate rows, not their sum", () => {
    const breakdown = shiftBreakdown(priced({}));
    expect(rows(breakdown.supplement.segments)).toEqual([
      [960, 1440, 18.5, 8],
      [1080, 1260, 22, 3],
      [1260, 1440, 45, 3],
    ]);
    expect(breakdown.supplement.amount).toBe(349);
    expect(breakdown.overtime.segments).toEqual([]);
  });

  test("overtime lists its premium alone, and the supplements kept on top show with the others", () => {
    const overtime: OvertimeConfig = {
      enabled: true,
      weeklyThresholdHours: 4,
      retainSupplements: true,
      rules: [false, true].map((appliesOnHolidays) => ({ days: ALL_DAYS, appliesOnHolidays, from: "00:00", to: "24:00", percent: 50 })),
    };
    const shift = priced({ overtime });
    const breakdown = shiftBreakdown(shift);
    expect(rows(breakdown.overtime.segments)).toEqual([[1200, 1440, 100, 4]]);
    expect(breakdown.overtime.amount).toBe(400);
    expect(rows(breakdown.supplement.segments)).toEqual([
      [960, 1440, 18.5, 8],
      [1080, 1260, 22, 3],
      [1260, 1440, 45, 3],
    ]);
    expect(breakdown.supplement.amount + breakdown.overtime.amount).toBeCloseTo(shift.computed.supplementPay, 6);
  });
});
