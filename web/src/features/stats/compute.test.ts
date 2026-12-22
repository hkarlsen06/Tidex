import { describe, expect, test } from "bun:test";
import type { PayJobRow, PayrollInput, PaySnapshotRow, PayShiftRow, PricedShift } from "@payroll";
import { buildCumulativeData, buildDayStats, buildEmploymentData, computeFullYear, computeStats, computeYearStats, yearToDate } from "./compute";
import { buildStatsLattice } from "./lattice";
import type { Today } from "./types";
import { buildYearLattice } from "./yearLattice";

// Cases derived from ios/TidexAppTests/StatsServiceCalendarMathTests.swift, plus runs through the engine.
const priced = (date: string, hours: number, gross = 1000, taxPercent = 0): PricedShift =>
  ({
    shift: { id: date, shift_date: date, start_time: "08:00", end_time: "16:00" },
    jobId: null,
    computed: { id: date, durationHours: hours, paidHours: hours, basePay: gross, supplementPay: 0, gross },
    taxEnabled: taxPercent > 0,
    taxPercentage: taxPercent,
    calculationContext: null,
  }) as unknown as PricedShift;

const weekdays = (year: number, month: number) => {
  const days: string[] = [];
  for (let day = 1; day <= new Date(Date.UTC(year, month, 0)).getUTCDate(); day++) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday >= 1 && weekday <= 5) days.push(`${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`);
  }
  return days;
};

describe("employment", () => {
  test("is full for every weekday worked regardless of month length", () => {
    // September 2026 has 22 weekdays and February 2026 has 20; both are full-time at 7.5 h a day.
    const shifts = [...weekdays(2026, 9), ...weekdays(2026, 2)].map((date) => priced(date, 7.5));
    const employment = buildEmploymentData(2026, shifts, []);
    for (const month of [2, 9]) expect(employment.monthlyData[month - 1]!.averagePercentage).toBeCloseTo(100, 3);
    expect(employment.yearlyAverage).toBeCloseTo(100, 3);
  });

  test("counts weekend hours toward the month", () => {
    // 20 h on Saturdays in September 2026 against 22 weekdays x 7.5 h = 165 h full time.
    const employment = buildEmploymentData(2026, ["2026-09-05", "2026-09-12"].map((date) => priced(date, 10)), []);
    expect(employment.monthlyData[8]!.averagePercentage).toBeCloseTo(Math.round((20 / 165) * 1000) / 10, 3);
  });

  test("a full-time week is 40 hours without break deduction", () => {
    const snapshot = { id: "s", hourly_wage: 200, supplements: { rules: [] }, break_enabled: false } as PaySnapshotRow;
    expect(buildEmploymentData(2026, [], [snapshot]).fullTimeHoursPerWeek).toBe(40);
    expect(buildEmploymentData(2026, [], []).fullTimeHoursPerWeek).toBe(37.5);
  });
});

describe("pace", () => {
  const long = [priced("2026-01-10", 8, 300), priced("2026-01-31", 8, 500)];
  const pay = (shift: PricedShift) => shift.computed.gross;
  const cumulative = (today: Today) =>
    buildCumulativeData({ currentMonthShifts: [], previousMonthShifts: long, targetYear: 2026, targetMonth: 2, previousMonth: 1, today, pay });

  test("a finished month ends on the whole total of a longer previous month", () => {
    const data = cumulative({ year: 2026, month: 3, day: 15 });
    expect(data).toHaveLength(28);
    expect(data.at(-1)!.lastMonth).toBeCloseTo(800, 3);
    expect(data.some((d) => d.isToday)).toBe(false);
  });

  test("the running month compares the same day on its last day", () => {
    const data = cumulative({ year: 2026, month: 2, day: 28 });
    expect(data.at(-1)!.lastMonth).toBeCloseTo(300, 3);
    expect(data.at(-1)!.isToday).toBe(true);
    expect(data.some((d) => d.isFuture)).toBe(false);
  });

  test("days after today are future in the running month", () => {
    const data = cumulative({ year: 2026, month: 2, day: 10 });
    expect(data.filter((d) => d.isFuture)).toHaveLength(18);
  });

  test("days are one per calendar day and add up", () => {
    const worked = [priced("2027-01-05", 8, 400), priced("2027-01-11", 8)];
    const days = buildDayStats({ primaryShifts: worked, includedShifts: worked, year: 2027, month: 1, pay });
    expect(days).toHaveLength(31);
    expect(days[10]!.earnings).toBeCloseTo(1000, 3);
    expect(days[4]!.hours).toBe(8);
  });

  test("shifts beyond the primary currency's are counted as other-currency shifts", () => {
    const [a, b] = [priced("2027-01-05", 8), priced("2027-01-05", 8)];
    const days = buildDayStats({ primaryShifts: [a!], includedShifts: [a!, b!], year: 2027, month: 1, pay });
    expect(days[4]).toMatchObject({ shifts: 1, otherCurrencyShifts: 1 });
  });
});

describe("year to date", () => {
  const today = (year: number, month: number, day: number): Today => ({ year, month, day });
  const focus = [priced("2026-01-10", 8, 1000), priced("2026-03-15", 8, 500), priced("2026-03-16", 8, 700)];
  const previous = [priced("2025-02-01", 8, 400), priced("2025-03-15", 8, 300), priced("2025-03-16", 8, 900)];

  test("stops at the same date last year", () => {
    expect(yearToDate(2026, focus, previous, today(2026, 3, 15))).toEqual({ focus: 1500, previous: 700 });
  });

  test("counts pay before tax", () => {
    const taxed = [priced("2026-01-10", 8, 1000, 30), priced("2026-03-15", 8, 500, 30)];
    expect(yearToDate(2026, taxed, [priced("2025-02-01", 8, 400, 30)], today(2026, 3, 15))).toEqual({ focus: 1500, previous: 400 });
  });

  test("29 February compares with 28 February last year", () => {
    const result = yearToDate(2028, [priced("2028-02-29", 8, 500)], [priced("2027-02-28", 8, 300), priced("2027-03-01", 8, 900)], today(2028, 2, 29));
    expect(result?.previous).toBe(300);
  });

  test("only the running year has pay to date", () => {
    expect(yearToDate(2025, focus, previous, today(2026, 3, 15))).toBeNull();
  });
});

// A job with pay set up at 200 an hour: a shift from 08:00 to 16:00 is 7.5 paid hours, 1500.
const NOV_12 = new Date("2026-11-12T10:00:00Z");
const ZONE = "Europe/Oslo";
const job = (id: string, extra: Partial<PayJobRow> = {}): PayJobRow => ({ id, name: id, currency: "kr", is_default: false, sort_order: 0, ...extra });
const snapshot = (jobId: string, tax = false): PaySnapshotRow => ({
  id: `snap-${jobId}`,
  job_id: jobId,
  hourly_wage: 200,
  supplements: { rules: [] },
  overtime: { enabled: false, weeklyThresholdHours: 37.5, rules: [] },
  tax_enabled: tax,
  tax_percentage: tax ? 30 : 0,
});
const shift = (id: string, jobId: string, date: string): PayShiftRow => ({ id, job_id: jobId, shift_date: date, start_time: "08:00", end_time: "16:00" });

function payroll(shifts: PayShiftRow[], options: { tax?: boolean } = {}): PayrollInput {
  return {
    settings: { currency: "kr", payroll_day: 15 },
    jobs: [job("a", { is_default: true }), job("b")],
    snapshots: [snapshot("a", options.tax), snapshot("b", options.tax)],
    shifts,
    recurring: [],
  };
}

describe("through the engine", () => {
  const input = payroll([
    shift("1", "a", "2026-10-05"),
    shift("2", "a", "2026-11-03"),
    shift("3", "a", "2026-11-04"),
    shift("4", "b", "2026-11-05"),
    shift("5", "a", "2026-11-20"),
  ]);
  const stats = (jobId: string | null, payrollInput = input) =>
    computeStats({ payroll: payrollInput, year: 2026, month: 11, jobId, now: NOV_12, timeZone: ZONE });

  test("sums the month, compares with the month before, and splits what is earned from what is planned", () => {
    const data = stats(null);
    expect(data.currentMonth).toMatchObject({ totalEarnings: 6000, shiftCount: 4, totalHours: 30 });
    expect(data.lastMonth).toMatchObject({ totalEarnings: 1500, shiftCount: 1 });
    expect(data.percentageChange).toBeCloseTo(300, 6);
    // The Nov 20 shift is still planned, so 4500 of the 6000 is earned.
    expect(data.earnedSoFar).toBe(4500);
    expect(data.days.map((d) => d.earnings).reduce((a, b) => a + b, 0)).toBe(6000);
    expect(data.thisMonthCumulative.at(-1)).toMatchObject({ currentMonth: 6000, lastMonth: 1500 });
    expect(data.thisMonthCumulative.find((d) => d.isToday)?.day).toBe(12);
    expect(data.yearlyIncome?.[10]).toMatchObject({ monthNumber: 11, earnings: 6000, shifts: 4 });
    expect(data.yearlyIncome?.[9]).toMatchObject({ monthNumber: 10, earnings: 1500 });
  });

  test("the job filter changes every figure", () => {
    const onlyB = stats("b");
    expect(onlyB.currentMonth).toMatchObject({ totalEarnings: 1500, shiftCount: 1 });
    expect(onlyB.lastMonth.totalEarnings).toBe(0);
    expect(onlyB.percentageChange).toBeNull();
    expect(onlyB.earnedSoFar).toBeNull();
    expect(stats("a").currentMonth.totalEarnings).toBe(4500);
  });

  test("a shift left out for overlapping another job's stays out under its own job's filter", () => {
    // B's shift runs an hour longer on 3 November, so A's cheaper one counts.
    const overlapping = payroll([...input.shifts, { ...shift("6", "b", "2026-11-03"), end_time: "17:00" }]);
    const [all, a, b] = [null, "a", "b"].map((jobId) => stats(jobId, overlapping).currentMonth);
    expect(all).toMatchObject({ totalEarnings: 6000, shiftCount: 4 });
    expect(a).toMatchObject({ totalEarnings: 4500, shiftCount: 3 });
    expect(b).toMatchObject({ totalEarnings: 1500, shiftCount: 1 });
    const year = computeYearStats({ payroll: overlapping, year: 2026, jobId: "b", now: NOV_12, timeZone: ZONE });
    expect(year.months[10]).toMatchObject({ earnings: 1500, shifts: 1 });
  });

  test("after tax the days, the pace and the year add up to the net total", () => {
    const taxed = stats(null, payroll(input.shifts, { tax: true }));
    expect(taxed.tax).toEqual({ enabled: true, percentage: 30 });
    expect(taxed.currentMonth.totalEarningsNet).toBeCloseTo(4200, 6);
    expect(taxed.days.reduce((sum, d) => sum + d.earnings, 0)).toBeCloseTo(4200, 6);
    expect(taxed.thisMonthCumulative.at(-1)!.currentMonth).toBeCloseTo(4200, 6);
    expect(taxed.yearlyIncome?.[10]?.earnings).toBeCloseTo(4200, 6);
    expect(buildStatsLattice(taxed, { year: 2026, month: 11, day: 12 }).hero.amount).toBeCloseTo(4200, 6);
  });

  test("a month with no shifts takes its tax basis from the settings", () => {
    const empty = computeStats({ payroll: payroll([], { tax: true }), year: 2026, month: 5, jobId: null, now: NOV_12, timeZone: ZONE });
    expect(empty.tax.enabled).toBe(true);
    expect(empty.currentMonth.shiftCount).toBe(0);
  });

  test("the year page has twelve months, the previous year, and pay to date for the running year", () => {
    const data = computeYearStats({ payroll: input, year: 2026, jobId: null, now: NOV_12, timeZone: ZONE });
    expect(data.months).toHaveLength(12);
    expect(data.months[9]).toMatchObject({ earnings: 1500, shifts: 1 });
    expect(data.months[10]).toMatchObject({ earnings: 6000, shifts: 4, hours: 30 });
    // Through 12 November: the October shift and the three shifts of 3 to 5 November.
    expect(data.toDate).toEqual({ focus: 6000, previous: 0 });
    const lattice = buildYearLattice(data, { year: 2026, month: 11, day: 12 });
    expect(lattice.hero.amount).toBe(7500);
    expect(lattice.metrics.perHour).toBeCloseTo(200, 6);
    expect(lattice.hero.change).toEqual({ kind: "noPreviousPay" });
  });

  test("a full year computed once serves both pages", () => {
    const fullYear = computeFullYear(input, 2026, ZONE, null);
    const month = computeStats({ payroll: input, fullYear, year: 2026, month: 11, jobId: null, now: NOV_12, timeZone: ZONE });
    expect(month.currentMonth.totalEarnings).toBe(6000);
  });
});
