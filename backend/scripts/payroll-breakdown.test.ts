import { describe, expect, test } from "bun:test";
import {
  computeShiftsForMonth,
  type OvertimeConfig,
  type PayJobRow,
  type PayrollInput,
  type PayShiftRow,
  type PaySnapshotRow,
  type PricedShift,
  payoutShiftBreakdown,
  supplementSegmentTimeRange,
} from "../convex/lib/shared/payroll";

const OSLO = "Europe/Oslo";
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

const job: PayJobRow = { id: "work", name: "work", currency: "kr", is_default: true, sort_order: 0 };

const snapshot = (fields: Partial<PaySnapshotRow> = {}): PaySnapshotRow => ({
  id: "pay",
  job_id: "work",
  hourly_wage: 200,
  supplements: { rules: [] },
  tax_enabled: false,
  break_enabled: false,
  ...fields,
});

const shift = (id: string, date: string, start: string, end: string): PayShiftRow => ({
  id,
  job_id: "work",
  shift_date: date,
  start_time: start,
  end_time: end,
});

function price(pay: Partial<PaySnapshotRow>, shifts: PayShiftRow[], year = 2026, month = 11): PricedShift[] {
  const input: PayrollInput = {
    settings: { payroll_day: 20 },
    jobs: [job],
    snapshots: [snapshot(pay)],
    shifts,
    recurring: [],
  };
  return computeShiftsForMonth(input, year, month, OSLO);
}

const evening = { rules: [{ days: ALL_DAYS, from: "18:00", to: "22:00", rate: 30 }] };
const withBreak = { break_enabled: true, break_method: "proportional" as const, break_threshold_hours: 5, break_deduction_minutes: 30 };

describe("payout shift breakdown", () => {
  test("a shift without a break shows the computed pay and one supplement line", () => {
    const shifts = price({ supplements: evening }, [shift("a", "2026-11-10", "16:00", "22:00")]);
    const breakdown = payoutShiftBreakdown(shifts);
    const computed = shifts[0].computed;
    expect(breakdown.basePay).toBe(computed.basePay);
    expect(breakdown.supplementPay).toBe(computed.supplementPay);
    expect(breakdown.postDeductions).toBe(0);
    expect(breakdown.postDeductionParts).toEqual([]);
    expect(breakdown.supplementLines).toEqual([
      { id: "1080.0-1320.0-30.0-false-", fromMin: 1080, toMin: 1320, rate: 30, hours: 4, isOvertime: false, group: "", amount: 120 },
    ]);
  });

  test("a proportional break shows pay before the deduction, with parts that add up to it", () => {
    const shifts = price({ supplements: evening, ...withBreak }, [shift("a", "2026-11-10", "14:00", "22:00")]);
    const computed = shifts[0].computed;
    expect(computed.breakAudit.deductedHours).toBeGreaterThan(0);

    const breakdown = payoutShiftBreakdown(shifts);
    const partsTotal = breakdown.postDeductionParts.reduce((total, part) => total + part.amount, 0);
    expect(breakdown.postDeductions).toBeGreaterThan(0);
    expect(partsTotal).toBeCloseTo(breakdown.postDeductions, 6);
    expect(breakdown.postDeductionParts[0].kind).toBe("base");
    expect(breakdown.postDeductionParts.some((part) => part.kind === "supplement")).toBe(true);
    expect(breakdown.basePay + breakdown.supplementPay - breakdown.postDeductions).toBeCloseTo(computed.gross, 2);
    expect(breakdown.supplementLines).toHaveLength(1);
    expect(breakdown.supplementLines[0].hours).toBe(4);
  });

  test("weekly overtime is flagged as its own supplement line", () => {
    const overtime: OvertimeConfig = {
      enabled: true,
      weeklyThresholdHours: 8,
      rules: [false, true].map((appliesOnHolidays) => ({
        days: ALL_DAYS,
        appliesOnHolidays,
        from: "00:00",
        to: "24:00",
        percent: 50,
      })),
    };
    const shifts = price({ overtime }, [
      shift("mon", "2026-11-09", "08:00", "16:00"),
      shift("tue", "2026-11-10", "08:00", "12:00"),
    ]);
    const breakdown = payoutShiftBreakdown(shifts);
    const overtimeLines = breakdown.supplementLines.filter((line) => line.isOvertime);
    expect(overtimeLines).toHaveLength(1);
    expect(overtimeLines[0].hours).toBe(4);
    expect(overtimeLines[0].fromMin).toBe(480);
    expect(overtimeLines[0].toMin).toBe(720);
    expect(breakdown.supplementPay).toBeCloseTo(overtimeLines[0].amount, 6);
  });

  test("the same supplement window on two shifts is one line with summed hours", () => {
    const shifts = price({ supplements: evening }, [
      shift("a", "2026-11-10", "16:00", "22:00"),
      shift("b", "2026-11-11", "16:00", "22:00"),
    ]);
    const { supplementLines, supplementPay } = payoutShiftBreakdown(shifts);
    expect(supplementLines).toHaveLength(1);
    expect(supplementLines[0].hours).toBe(8);
    expect(supplementLines[0].amount).toBe(240);
    expect(supplementPay).toBe(240);
  });
});

describe("supplements that overlap", () => {
  // Trygve's setup: an all-day top-up that adds on top of the agreement's evening supplements.
  const topUp = { days: ALL_DAYS, from: "00:00", to: "24:00", rate: 18.5, stackingGroup: "add-on:top-up", origin: "local" as const };
  const agreement = {
    rules: [
      { days: ALL_DAYS, from: "18:00", to: "21:00", rate: 22 },
      { days: ALL_DAYS, from: "21:00", to: "24:00", rate: 45 },
      topUp,
    ],
  };
  const lineOf = (line: { fromMin: number; toMin: number; rate: number; hours: number; isOvertime: boolean }) =>
    [line.fromMin, line.toMin, line.rate, line.hours, line.isOvertime];

  test("each supplement is its own line, never their sum", () => {
    const shifts = price({ supplements: agreement }, [shift("thu", "2026-11-12", "16:00", "24:00")]);
    const { supplementLines, supplementPay } = payoutShiftBreakdown(shifts);
    expect(supplementLines.map(lineOf)).toEqual([
      [960, 1440, 18.5, 8, false],
      [1080, 1260, 22, 3, false],
      [1260, 1440, 45, 3, false],
    ]);
    expect(supplementLines.reduce((sum, line) => sum + line.amount, 0)).toBeCloseTo(supplementPay, 6);
    expect(shifts[0].computed.supplementPay).toBe(148 + 201);
  });

  test("two supplements at the same rate in different groups stay apart", () => {
    const weekend = { days: ALL_DAYS, from: "18:00", to: "24:00", rate: 18.5, stackingGroup: "weekend" };
    const shifts = price({ supplements: { rules: [topUp, weekend] } }, [shift("a", "2026-11-12", "16:00", "24:00")]);
    expect(payoutShiftBreakdown(shifts).supplementLines.map(lineOf)).toEqual([
      [960, 1440, 18.5, 8, false],
      [1080, 1440, 18.5, 6, false],
    ]);
  });

  test("overtime shows its premium alone and keeps the supplements on their own lines", () => {
    const overtime: OvertimeConfig = {
      enabled: true,
      weeklyThresholdHours: 4,
      retainSupplements: true,
      rules: [false, true].map((appliesOnHolidays) => ({ days: ALL_DAYS, appliesOnHolidays, from: "00:00", to: "24:00", percent: 50 })),
    };
    const shifts = price({ supplements: agreement, overtime }, [shift("thu", "2026-11-12", "16:00", "24:00")]);
    const { supplementLines, supplementPay } = payoutShiftBreakdown(shifts);
    expect(supplementLines.map(lineOf)).toEqual([
      [960, 1440, 18.5, 8, false],
      [1080, 1260, 22, 3, false],
      [1200, 1440, 100, 4, true],
      [1260, 1440, 45, 3, false],
    ]);
    expect(supplementLines.reduce((sum, line) => sum + line.amount, 0)).toBeCloseTo(supplementPay, 6);
  });

  test("a break takes from each supplement it covers on its own line", () => {
    const fixedBreak = { break_enabled: true, break_method: "fixed_offset" as const, break_threshold_hours: 5, break_deduction_minutes: 60, break_offset_minutes: 240 };
    const shifts = price({ supplements: agreement, ...fixedBreak }, [shift("thu", "2026-11-12", "16:00", "24:00")]);
    const breakdown = payoutShiftBreakdown(shifts);
    const parts = breakdown.postDeductionParts.filter((part) => part.kind === "supplement");
    expect(parts.map((part) => [part.segment?.fromMin, part.segment?.toMin, part.rate, part.hours, part.amount])).toEqual([
      [960, 1440, 18.5, 1, 18.5],
      [1080, 1260, 22, 1, 22],
    ]);
    expect(breakdown.basePay + breakdown.supplementPay - breakdown.postDeductions).toBeCloseTo(shifts[0].computed.gross, 2);
  });
});

describe("supplementSegmentTimeRange", () => {
  test("marks the day after midnight", () => {
    expect(supplementSegmentTimeRange({ fromMin: 1320, toMin: 1500 })).toBe("22:00 – 01:00⁺¹");
    expect(supplementSegmentTimeRange({ fromMin: 1440, toMin: 1500 })).toBe("00:00⁺¹ – 01:00⁺¹");
    expect(supplementSegmentTimeRange({ fromMin: 1080, toMin: 1320 })).toBe("18:00 – 22:00");
  });

  test("an end on midnight is 24:00 of the day it closes", () => {
    expect(supplementSegmentTimeRange({ fromMin: 1080, toMin: 1440 })).toBe("18:00 – 24:00");
    expect(supplementSegmentTimeRange({ fromMin: 0, toMin: 1440 })).toBe("00:00 – 24:00");
    expect(supplementSegmentTimeRange({ fromMin: 1500, toMin: 2880 })).toBe("01:00⁺¹ – 24:00⁺¹");
  });

  test("a night supplement on a cross-midnight shift ends on the next day", () => {
    const night = { rules: [{ days: ALL_DAYS, from: "22:00", to: "06:00", rate: 40 }] };
    const shifts = price({ supplements: night }, [shift("a", "2026-11-10", "20:00", "02:00")]);
    const lines = payoutShiftBreakdown(shifts).supplementLines;
    expect(lines.length).toBeGreaterThan(0);
    expect(supplementSegmentTimeRange(lines[lines.length - 1])).toContain("⁺¹");
  });
});

describe("an own-wage addition", () => {
  const evening = { rules: [{ days: ALL_DAYS, from: "18:00", to: "21:00", rate: 22 }] };
  const lineOf = (line: { fromMin: number; toMin: number; rate: number; hours: number; group: string }) =>
    [line.fromMin, line.toMin, line.rate, line.hours, line.group];

  test("shows as its own supplement and keeps gross", () => {
    const withAddition = price({ hourly_wage: 218.5, wage_addition: 18.5, supplements: evening }, [shift("a", "2026-11-12", "16:00", "22:00")]);
    const without = price({ hourly_wage: 218.5, supplements: evening }, [shift("a", "2026-11-12", "16:00", "22:00")]);
    const { basePay, supplementPay, gross } = withAddition[0].computed;
    expect(gross).toBe(without[0].computed.gross);
    expect([basePay, supplementPay]).toEqual([6 * 200, 6 * 18.5 + 3 * 22]);
    expect(payoutShiftBreakdown(withAddition).supplementLines.map(lineOf)).toEqual([
      [960, 1320, 18.5, 6, "wage-addition"],
      [1080, 1260, 22, 3, ""],
    ]);
  });

  test("a wage below the table rate stays in the base", () => {
    const shifts = price({ hourly_wage: 190, wage_addition: -10, supplements: evening }, [shift("a", "2026-11-12", "16:00", "22:00")]);
    expect(shifts[0].computed.basePay).toBe(6 * 190);
    expect(payoutShiftBreakdown(shifts).supplementLines.map(lineOf)).toEqual([[1080, 1260, 22, 3, ""]]);
  });

  test("overtime reads the whole wage before the addition moves out", () => {
    const overtime: OvertimeConfig = {
      enabled: true,
      weeklyThresholdHours: 4,
      rules: [false, true].map((appliesOnHolidays) => ({ days: ALL_DAYS, appliesOnHolidays, from: "00:00", to: "24:00", percent: 50 })),
    };
    const shifts = price({ hourly_wage: 218.5, wage_addition: 18.5, overtime }, [shift("a", "2026-11-12", "16:00", "22:00")]);
    const lines = payoutShiftBreakdown(shifts).supplementLines;
    expect(lines.map(lineOf)).toEqual([
      [960, 1320, 18.5, 6, "wage-addition"],
      [1200, 1320, 109.25, 2, ""],
    ]);
    expect(shifts[0].computed.gross).toBe(6 * 218.5 + 2 * 109.25);
  });

  test("the payout sheet sums the addition into one line across shifts at different times", () => {
    const shifts = price({ hourly_wage: 218.5, wage_addition: 18.5 }, [
      shift("a", "2026-11-12", "16:00", "22:00"),
      shift("b", "2026-11-13", "08:00", "12:00"),
    ]);
    const lines = payoutShiftBreakdown(shifts).supplementLines;
    expect(lines.map((line) => [line.rate, line.hours, line.amount, line.group])).toEqual([[18.5, 10, 185, "wage-addition"]]);
  });
});
