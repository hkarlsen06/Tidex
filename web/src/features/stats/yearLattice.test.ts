import { describe, expect, test } from "bun:test";
import { buildYearLattice } from "./yearLattice";
import { emptyYearStats, type Today, type YearMonthStats, type YearToDate } from "./types";

// Cases derived from ios/TidexAppTests/StatsYearLatticeTests.swift. `now` there is 12 Nov 2026.
const NOV_12: Today = { year: 2026, month: 11, day: 12 };

function lattice(
  year: number,
  pay: Record<number, number>,
  options: { previousPay?: Record<number, number>; netShare?: number; previousNetShare?: number; toDate?: YearToDate } = {},
) {
  const { previousPay = {}, netShare = 1, previousNetShare = 1, toDate = null } = options;
  const months = (values: Record<number, number>, share: number): YearMonthStats[] =>
    Array.from({ length: 12 }, (_, i) => {
      const earnings = values[i + 1] ?? 0;
      const hours = earnings / 200;
      return { month: i + 1, earnings, earningsNet: earnings * share, earningsHours: hours, hours, shifts: earnings > 0 ? 1 : 0 };
    });
  return buildYearLattice(
    {
      ...emptyYearStats(year),
      tax: { enabled: netShare < 1, percentage: (1 - netShare) * 100 },
      months: months(pay, netShare),
      previousMonths: months(previousPay, previousNetShare),
      toDate,
    },
    NOV_12,
  );
}

describe("months ledger", () => {
  test("a best month needs one month above the rest", () => {
    const clear = lattice(2025, { 3: 9000, 7: 12000 });
    const tied = lattice(2025, { 3: 12000, 7: 12000, 9: 6000 });
    const unpaid = lattice(2025, {});
    expect(clear.months.rows.filter((r) => r.isBest).map((r) => r.id)).toEqual([7]);
    expect(clear.months.headline).toEqual({ kind: "best", month: 7, amount: 12000 });
    expect(tied.months.rows.some((r) => r.isBest)).toBe(false);
    expect(tied.months.headline).toEqual({ kind: "tied", perPaidMonth: 10000 });
    expect(unpaid.months.rows.some((r) => r.isBest)).toBe(false);
    expect(unpaid.months.headline).toEqual({ kind: "noPay", year: 2025 });
  });

  test("months after the current month are scheduled", () => {
    const running = lattice(2026, { 10: 9000, 11: 4000, 12: 6900 });
    const past = lattice(2025, { 12: 6900 });
    const future = lattice(2027, { 1: 3000 });
    expect(running.months.rows.filter((r) => r.isAhead).map((r) => r.id)).toEqual([12]);
    expect(running.months.rows.filter((r) => r.isCurrent).map((r) => r.id)).toEqual([11]);
    expect(running.currentMonth).toBe(11);
    expect(past.months.rows.some((r) => r.isAhead || r.isCurrent)).toBe(false);
    expect(future.months.rows.filter((r) => r.isAhead)).toHaveLength(12);
  });

  test("the best month is one that has been reached", () => {
    // December has the most pay, but in November it is only scheduled.
    const running = lattice(2026, { 10: 9000, 11: 4000, 12: 16900 });
    const ahead = lattice(2027, { 1: 3000, 2: 5000 });
    expect(running.months.rows.filter((r) => r.isBest).map((r) => r.id)).toEqual([10]);
    expect(running.months.headline).toEqual({ kind: "best", month: 10, amount: 9000 });
    expect(ahead.months.rows.some((r) => r.isBest)).toBe(false);
    expect(ahead.months.headline).toEqual({ kind: "tied", perPaidMonth: 4000 });
  });

  test("rows and pay per hour use the hero's basis", () => {
    const l = lattice(2025, { 3: 12500 }, { previousPay: { 5: 10000 }, netShare: 0.6, previousNetShare: 0.9 });
    expect(l.hero.qualifier).toEqual({ kind: "taxed", gross: 12500 });
    expect(l.months.rows[2]!.earnings).toBeCloseTo(l.hero.amount, 3);
    expect(l.months.rows[4]!.previousEarnings).toBeCloseTo(9000, 3);
    expect(l.months.headline).toEqual({ kind: "best", month: 3, amount: 7500 });
    expect(l.metrics.perHour).toBeCloseTo(7500 / 62.5, 3);
    expect(l.months.hasPreviousYear).toBe(true);
  });

  test("always twelve month rows", () => {
    const l = buildYearLattice(
      { ...emptyYearStats(2024), months: [{ month: 4, earnings: 5000, earningsNet: 5000, earningsHours: 25, hours: 25, shifts: 3 }], previousMonths: [] },
      NOV_12,
    );
    expect(l.months.rows.map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(l.months.rows[3]!.earnings).toBeCloseTo(5000, 3);
    expect(l.employment.months).toHaveLength(12);
    expect(l.metrics.perHour).toBeCloseTo(200, 3);
  });
});

describe("year hero", () => {
  test("a finished year compares whole years before tax", () => {
    expect(lattice(2025, { 3: 12500 }, { previousPay: { 5: 10000 } }).hero.change).toEqual({ kind: "percent", value: 25 });
    const taxed = lattice(2025, { 3: 12500 }, { previousPay: { 5: 10000 }, netShare: 0.6, previousNetShare: 0.9 });
    expect(taxed.hero.amount).toBeCloseTo(7500, 3);
    expect(taxed.hero.change).toEqual({ kind: "percent", value: 25 });
  });

  test("an empty year says whether it has started", () => {
    const ahead = lattice(2027, {});
    const past = lattice(2024, {});
    expect(ahead.hero.qualifier).toEqual({ kind: "noShifts", isAhead: true });
    expect(ahead.hero.earnedSoFar).toBeNull();
    expect(past.hero.qualifier).toEqual({ kind: "noShifts", isAhead: false });
    expect(past.months.hasPreviousYear).toBe(false);
  });

  test("the running year compares the same date last year", () => {
    const l = lattice(2026, { 3: 20000 }, { previousPay: { 3: 10000 }, toDate: { focus: 15000, previous: 10000 } });
    expect(l.hero.change).toEqual({ kind: "percentSameTime", value: 50 });
  });

  test("no comparison without previous pay", () => {
    expect(lattice(2025, { 3: 9000 }).hero.change).toEqual({ kind: "noPreviousPay" });
    const running = lattice(2026, { 3: 9000 }, { previousPay: { 12: 4000 }, toDate: { focus: 9000, previous: 0 } });
    expect(running.hero.change).toEqual({ kind: "noPreviousPay" });
  });

  test("a future year compares its scheduled pay with the previous year", () => {
    expect(lattice(2027, { 1: 3000 }, { previousPay: { 1: 4000 } }).hero.change).toEqual({ kind: "percent", value: -25 });
  });
});
