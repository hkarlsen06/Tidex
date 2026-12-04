import { describe, expect, test } from "bun:test";
import { buildStatsLattice, completedAverageRange, completedMonthsAverage, isoWeekOf, niceCeiling, type DayCell } from "./lattice";
import { emptyStats, type EmploymentData, type StatsData, type Today } from "./types";

// Cases derived from ios/TidexAppTests/StatsLatticeTests.swift. `now` there is 12 Nov 2026 unless said.
const NOV_12: Today = { year: 2026, month: 11, day: 12 };

function lattice(
  year: number,
  month: number,
  pay: Record<number, number>,
  options: { shiftCount?: number; previousPay?: number; yearlyIncome?: Record<number, number>; today?: Today } = {},
) {
  const dayCount = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const days = Array.from({ length: dayCount }, (_, i) => ({
    day: i + 1,
    earnings: pay[i + 1] ?? 0,
    hours: pay[i + 1] === undefined ? 0 : 7.5,
    shifts: pay[i + 1] === undefined ? 0 : 1,
    otherCurrencyShifts: 0,
  }));
  let running = 0;
  const cumulative = days.map((day) => {
    running += day.earnings;
    return { day: day.day, currentMonth: running, lastMonth: 0, isToday: false, isFuture: false };
  });
  const gross = Object.values(pay).reduce((sum, v) => sum + v, 0);
  const previousPay = options.previousPay ?? 0;
  const stats: StatsData = {
    ...emptyStats(year, month),
    currentMonth: {
      totalEarnings: gross,
      totalEarningsNet: gross,
      totalHours: Object.keys(pay).length * 7.5,
      shiftCount: options.shiftCount ?? Object.keys(pay).length,
    },
    lastMonth: { totalEarnings: previousPay, totalEarningsNet: previousPay, totalHours: 0, shiftCount: previousPay > 0 ? 1 : 0 },
    thisMonthCumulative: cumulative,
    days,
    yearlyIncome: options.yearlyIncome
      ? Object.entries(options.yearlyIncome).map(([m, earnings]) => ({
          monthNumber: Number(m),
          year,
          earnings,
          hours: 0,
          shifts: earnings > 0 ? 1 : 0,
        }))
      : null,
  };
  return buildStatsLattice(stats, options.today ?? NOV_12);
}

const hasDays = (cells: DayCell[]) => cells.some((c) => c.kind === "day");
const dayOf = (c: DayCell | undefined) => (c?.kind === "day" ? c.stats.day : null);

describe("week grid", () => {
  test("a four-week February keeps six rows", () => {
    // 1 February 2021 is a Monday, so its 28 days fill exactly four rows.
    const l = lattice(2021, 2, {});
    expect(l.weeks.rows.map((r) => r.cells.length)).toEqual([7, 7, 7, 7, 7, 7]);
    expect(l.weeks.rows.map((r) => hasDays(r.cells))).toEqual([true, true, true, true, false, false]);
    expect(dayOf(l.weeks.rows[0]!.cells[0])).toBe(1);
    expect(dayOf(l.weeks.rows[3]!.cells[6])).toBe(28);
    expect(l.pace.dayCount).toBe(28);
    expect(l.pace.focus.values).toHaveLength(31);
    expect(l.year.months).toHaveLength(12);
  });

  test("a month starting on Sunday uses all six rows", () => {
    // 1 March 2026 is a Sunday, so days 30 and 31 land in the sixth row.
    const rows = lattice(2026, 3, {}).weeks.rows;
    expect(rows.map((r) => hasDays(r.cells))).toEqual(Array(6).fill(true));
    expect(rows[0]!.cells.map(dayOf)).toEqual([null, null, null, null, null, null, 1]);
    expect(rows[5]!.cells.map(dayOf)).toEqual([30, 31, null, null, null, null, null]);
  });

  test("January 2027 starts in ISO week 53", () => {
    expect(lattice(2027, 1, {}).weeks.rows.map((r) => r.isoWeek)).toEqual([53, 1, 2, 3, 4, 5]);
    expect(isoWeekOf(2027, 1, 4)).toBe(1);
    expect(isoWeekOf(2026, 12, 31)).toBe(53);
  });

  test("week totals add up to the month", () => {
    // November 2026 starts on a Sunday, so the first and last rows are partial.
    const pay = { 1: 2310, 3: 1480, 9: 1480, 14: 2240, 22: 2310, 30: 1480 };
    const l = lattice(2026, 11, pay, { today: { year: 2026, month: 12, day: 3 } });
    expect(l.weeks.rows.reduce((sum, r) => sum + r.total, 0)).toBeCloseTo(Object.values(pay).reduce((a, b) => a + b, 0), 3);
    expect(l.weeks.rows[0]!.total).toBeCloseTo(2310, 3);
    expect(l.weeks.rows[5]!.total).toBeCloseTo(1480, 3);
  });

  test("a best week needs two paid weeks and one above the rest", () => {
    const clear = lattice(2026, 9, { 1: 500, 9: 900 });
    const tied = lattice(2026, 9, { 1: 900, 9: 900 });
    const single = lattice(2026, 9, { 9: 900, 10: 400 });
    const unpaid = lattice(2026, 9, {}, { shiftCount: 2 });
    expect(clear.weeks.rows.map((r) => r.isBest)).toEqual([false, true, false, false, false, false]);
    expect(clear.weeks.headline).toEqual({ kind: "best", week: 37, amount: 900 });
    expect(tied.weeks.rows.some((r) => r.isBest)).toBe(false);
    expect(tied.weeks.headline).toEqual({ kind: "total", amount: 1800 });
    // One week with work is not praised as the best week.
    expect(single.weeks.rows.some((r) => r.isBest)).toBe(false);
    expect(single.weeks.headline).toEqual({ kind: "total", amount: 1300 });
    expect(unpaid.weeks.rows.some((r) => r.isBest)).toBe(false);
    expect(unpaid.weeks.headline).toEqual({ kind: "noPay", month: { year: 2026, month: 9 } });
  });

  test("a best day needs one day above the rest", () => {
    const clear = lattice(2026, 9, { 1: 500, 9: 900 });
    const tied = lattice(2026, 9, { 1: 900, 9: 900 });
    const ahead = lattice(2026, 12, { 5: 900, 19: 900 });
    expect(clear.weeks.readout.kind === "bestDay" && clear.weeks.readout.day.day).toBe(9);
    expect(tied.weeks.readout).toEqual({ kind: "hint" });
    expect(ahead.weeks.readout).toEqual({ kind: "hint" });
  });

  test("a future month is all scheduled", () => {
    const l = lattice(2026, 12, { 5: 1000, 19: 1500 });
    const marks = l.weeks.rows.flatMap((r) => r.cells).flatMap((c) => (c.kind === "day" && c.stats.shifts > 0 ? [c.mark] : []));
    expect(l.phase).toEqual({ kind: "future" });
    expect(marks).toEqual([
      { kind: "scheduled", share: 1000 / 1500 },
      { kind: "scheduled", share: 1 },
    ]);
    expect(l.pace.focus.solidThrough).toBe(0);
    expect(l.pace.reference).toEqual({ kind: "monthEnd", day: 31 });
    expect(l.pace.headline).toEqual({ kind: "alone" });
    expect(l.weeks.headline).toEqual({ kind: "busiestAhead", week: 51 });
    expect(l.weeks.rows.some((r) => r.isCurrent)).toBe(false);
    expect(l.weeks.rows.map((r) => r.isPlannedOnly)).toEqual([true, false, true, false, false, false]);
  });

  test("the current week counts its worked days so far", () => {
    // 12 November 2026 is the Thursday of ISO week 46. The Saturday shift is still scheduled.
    const pay = { 3: 1480, 9: 1480, 11: 1620, 12: 1480, 14: 2240 };
    const l = lattice(2026, 11, pay);
    const current = l.weeks.rows.find((r) => r.isCurrent)!;
    const today = current.cells.find((c) => c.kind === "day" && c.isToday);
    expect(l.weeks.rows.filter((r) => r.isCurrent).map((r) => r.isoWeek)).toEqual([46]);
    expect(dayOf(today)).toBe(12);
    expect(current.total).toBeCloseTo(6820, 3);
    expect(l.weeks.headline).toEqual({ kind: "soFar", amount: 4580, week: 46 });
    expect(l.weeks.readout.kind).toBe("day");
    expect(l.pace.reference).toEqual({ kind: "today", day: 12 });
    expect(l.pace.focus.solidThrough).toBe(12);
    const saturday = current.cells[5]!;
    expect(saturday.kind === "day" && saturday.mark).toEqual({ kind: "scheduled", share: 1 });
    expect(current.isPlannedOnly).toBe(false);
  });
});

describe("hero and pace", () => {
  test("an empty month says whether it has started", () => {
    const ahead = lattice(2027, 1, {});
    const past = lattice(2026, 3, {});
    expect(ahead.hero.qualifier).toEqual({ kind: "noShifts", isAhead: true });
    expect(ahead.year.standing).toEqual({ kind: "nothingPlanned" });
    expect(past.hero.qualifier).toEqual({ kind: "noShifts", isAhead: false });
    expect(past.year.standing).toEqual({ kind: "noPayInYear" });
  });

  test("pace compares only when the previous month has pay", () => {
    const versus = lattice(2026, 11, { 3: 1480 }, { previousPay: 900 });
    const alone = lattice(2026, 11, { 3: 1480 });
    expect(versus.pace.headline).toEqual({ kind: "versus", previous: { year: 2026, month: 10 } });
    expect(alone.pace.headline).toEqual({ kind: "alone" });
  });

  test("the previous month of January is December of the year before", () => {
    expect(lattice(2027, 1, {}).pace.previousMonth).toEqual({ year: 2026, month: 12 });
  });

  test("per hour divides the primary currency's pay by its paid hours", () => {
    const l = lattice(2026, 9, { 1: 1500, 2: 750 });
    expect(l.metrics.perHour).toBeCloseTo(2250 / 15, 6);
    expect(lattice(2026, 9, {}).metrics.perHour).toBeNull();
  });

  test("the pace scale rounds up to a short number with a floor of 1000", () => {
    expect(lattice(2026, 9, { 1: 120 }).pace.yMax).toBe(1000);
    expect(lattice(2026, 9, { 1: 2310, 2: 2310 }).pace.yMax).toBe(5000);
    expect([niceCeiling(0), niceCeiling(1001), niceCeiling(1501), niceCeiling(9100)]).toEqual([1, 1500, 2000, 10000]);
  });
});

describe("year standing", () => {
  test("the month stands against the year's average paid month", () => {
    // Three paid months average 20 000. December is only scheduled.
    const income = { 3: 10000, 9: 30000, 11: 20000, 12: 0 };
    const standing = (month: number, yearly: Record<number, number> = income) =>
      lattice(2026, month, {}, { yearlyIncome: yearly }).year.standing;
    expect(standing(9)).toEqual({ kind: "best" });
    expect(standing(3)).toEqual({ kind: "againstAverage", difference: -10000 });
    expect(standing(11)).toEqual({ kind: "againstAverage", difference: 0 });
    expect(standing(5)).toEqual({ kind: "noPayInMonth" });
    expect(standing(5, {})).toEqual({ kind: "noPayInYear" });
    expect(standing(12, { 3: 10000 })).toEqual({ kind: "nothingPlanned" });
    // A scheduled month with the year's highest pay is compared, not called the best.
    expect(standing(12, { 3: 10000, 12: 30000 })).toEqual({ kind: "againstAverage", difference: 10000 });
  });
});

describe("other currencies", () => {
  const entry = (jobName: string, currency: string, displayAmount: number) => ({
    key: `${jobName}|${currency}`,
    jobId: jobName,
    jobName,
    currency,
    grossAmount: displayAmount,
    netAmount: displayAmount,
    displayAmount,
    shiftCount: 1,
    completedShiftCount: 1,
    plannedShiftCount: 0,
    hasTaxEnabled: false,
  });
  const withAggregate = (secondary: ReturnType<typeof entry>[], hasMixedCurrency: boolean) =>
    buildStatsLattice({ ...emptyStats(2026, 11), currencyAggregate: { primary: entry("A", "kr", 100), secondary, hasMixedCurrency } }, NOV_12).hero.otherCurrencies;

  test("one other currency sums its entries, several are counted, none are absent", () => {
    expect(withAggregate([entry("B", "$", 20), entry("C", "$", 30)], true)).toEqual({ kind: "one", amount: 50, currency: "$" });
    expect(withAggregate([entry("B", "$", 20), entry("C", "€", 30)], true)).toEqual({ kind: "several", count: 2 });
    expect(withAggregate([entry("B", "$", 20)], false)).toEqual({ kind: "absent" });
  });
});

describe("employment", () => {
  const data = (months: Record<number, number>, year = 2026): EmploymentData => ({
    monthlyData: Array.from({ length: 12 }, (_, i) => ({
      monthNumber: i + 1,
      year,
      averagePercentage: months[i + 1] ?? 0,
      hasShifts: months[i + 1] !== undefined,
    })),
    yearlyAverage: null,
    fullTimeHoursPerWeek: 37.5,
  });

  test("only completed months with shifts count, and the range names contiguous months", () => {
    const employment = data({ 1: 50, 2: 60, 3: 70, 11: 80 });
    expect(completedMonthsAverage(employment, NOV_12)).toBe(60);
    expect(completedAverageRange(employment, NOV_12)).toEqual({ first: 1, last: 3 });
    const gap = data({ 1: 50, 3: 70 });
    expect(completedAverageRange(gap, NOV_12)).toBeNull();
    expect(completedMonthsAverage(gap, NOV_12)).toBe(60);
  });

  test("a past year counts every month, a future year none", () => {
    expect(completedMonthsAverage(data({ 6: 40, 12: 50 }, 2025), NOV_12)).toBe(45);
    expect(completedMonthsAverage(data({ 6: 40 }, 2027), NOV_12)).toBeNull();
  });

  test("the running month is left out of the average and drawn as running", () => {
    const l = buildStatsLattice({ ...emptyStats(2026, 11), employment: data({ 10: 60, 11: 80 }) }, NOV_12);
    expect(l.year.employment.months[9]).toEqual({ kind: "counted", value: 60 });
    expect(l.year.employment.months[10]).toEqual({ kind: "running", value: 80 });
    expect(l.year.employment.months[0]).toEqual({ kind: "noShifts" });
    expect(l.year.employment.average).toEqual({ kind: "average", value: 60, range: { first: 10, last: 10 } });
  });

  test("a year without data has no completed months and the 37.5-hour week", () => {
    const l = lattice(2026, 11, {});
    expect(l.year.employment.average).toEqual({ kind: "noCompletedMonths" });
    expect(l.year.employment.fullTimeHoursPerWeek).toBe(37.5);
  });
});
