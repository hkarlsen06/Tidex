import { payPerPaidHour } from "@payroll";
import {
  bestIndex,
  type Change,
  type EmploymentYear,
  type Hero,
  makeEmploymentYear,
  MONTH_SLOTS,
  type Metrics,
  monthIndex,
  niceCeiling,
  otherCurrencies,
  otherCurrencyEntries,
} from "./lattice";
import { emptyYearMonth, type Today, type YearMonthStats, type YearStatsData, type YearToDate } from "./types";

// The Stats screen for one year, padded to exactly 12 month slots. Port of StatsYearLattice.swift.
// Every amount is in the hero's basis, each month with its own deduction.

export type MonthRow = {
  /** The month, 1-12. */
  id: number;
  earnings: number;
  hours: number;
  shifts: number;
  /** The same month a year earlier, in the same currency and basis. */
  previousEarnings: number;
  /** After the real current month, so its pay is only scheduled. */
  isAhead: boolean;
  isCurrent: boolean;
  isBest: boolean;
};

export type MonthsHeadline =
  | { kind: "noPay"; year: number }
  | { kind: "best"; month: number; amount: number }
  /** Two or more months share the top, so the sentence gives pay per paid month instead. */
  | { kind: "tied"; perPaidMonth: number };

export type Months = {
  year: number;
  rows: MonthRow[];
  /** The scale of the bars and ticks, shared by both years. */
  yMax: number;
  headline: MonthsHeadline;
  /** False when the year before has no pay, so there are no ticks and nothing to name. */
  hasPreviousYear: boolean;
};

export type YearLattice = {
  year: number;
  hero: Hero;
  metrics: Metrics;
  months: Months;
  employment: EmploymentYear;
  /** The real current month when the year is this year. */
  currentMonth: number | null;
};

export const payOf = (month: YearMonthStats, afterTax: boolean) => (afterTax ? month.earningsNet : month.earnings);

export function buildYearLattice(stats: YearStatsData, today: Today): YearLattice {
  const months = padded(stats.months);
  const previousMonths = padded(stats.previousMonths);
  const afterTax = stats.tax.enabled;
  return {
    year: stats.year,
    hero: makeHero(stats, months, previousMonths, today),
    metrics: {
      hours: months.reduce((sum, m) => sum + m.hours, 0),
      shifts: months.reduce((sum, m) => sum + m.shifts, 0),
      perHour: perHour(months, afterTax),
    },
    months: makeMonths(
      stats.year,
      months.map((m) => payOf(m, afterTax)),
      previousMonths.map((m) => payOf(m, afterTax)),
      months,
      today,
    ),
    employment: makeEmploymentYear(stats.year, stats.employment, today),
    currentMonth: stats.year === today.year ? today.month : null,
  };
}

function padded(months: YearMonthStats[]): YearMonthStats[] {
  const byMonth = new Map<number, YearMonthStats>();
  for (const month of months) if (!byMonth.has(month.month)) byMonth.set(month.month, month);
  return Array.from({ length: MONTH_SLOTS }, (_, i) => byMonth.get(i + 1) ?? emptyYearMonth(i + 1));
}

/** Pay per paid hour in the primary currency, the rule the month page uses. */
function perHour(months: YearMonthStats[], afterTax: boolean): number | null {
  const pay = months.reduce((sum, m) => sum + payOf(m, afterTax), 0);
  const paidHours = months.reduce((sum, m) => sum + m.earningsHours, 0);
  return payPerPaidHour(pay, paidHours);
}

function makeHero(stats: YearStatsData, months: YearMonthStats[], previousMonths: YearMonthStats[], today: Today): Hero {
  const isAfterTax = stats.tax.enabled;
  const gross = months.reduce((sum, m) => sum + m.earnings, 0);
  const net = months.reduce((sum, m) => sum + m.earningsNet, 0);
  let qualifier: Hero["qualifier"];
  if (months.every((m) => m.shifts === 0)) qualifier = { kind: "noShifts", isAhead: stats.year > today.year };
  else if (isAfterTax) qualifier = { kind: "taxed", gross };
  else qualifier = { kind: "untaxed" };
  const secondary = otherCurrencyEntries(stats.currencyAggregate);
  return {
    period: { kind: "year", year: stats.year },
    isAfterTax,
    amount: isAfterTax ? net : gross,
    earnedSoFar: null,
    qualifier,
    change: change(stats.year, gross, previousMonths.reduce((sum, m) => sum + m.earnings, 0), stats.toDate, today),
    otherCurrencies: otherCurrencies(secondary),
    breakdown: secondary,
  };
}

/**
 * Compares before-tax pay, like the month page and Home. The running year compares the same
 * date in both years. Any other year compares whole years, which for a future year is its
 * scheduled pay.
 */
function change(year: number, total: number, previousTotal: number, toDate: YearToDate | null, today: Today): Change {
  if (year === today.year) {
    if (!toDate || !(toDate.previous > 0)) return { kind: "noPreviousPay" };
    return { kind: "percentSameTime", value: ((toDate.focus - toDate.previous) / toDate.previous) * 100 };
  }
  if (!(previousTotal > 0)) return { kind: "noPreviousPay" };
  return { kind: "percent", value: ((total - previousTotal) / previousTotal) * 100 };
}

function makeMonths(year: number, pay: number[], previousPay: number[], months: YearMonthStats[], today: Today): Months {
  const todayIndex = today.year * 12 + today.month;
  // A month after this one is only scheduled, so it cannot have been the best one yet.
  const reached = months.flatMap((month, index) => (monthIndex({ year, month: month.month }) <= todayIndex ? [index] : []));
  const bestReached = bestIndex(reached.map((index) => pay[index]!));
  const best = bestReached === null ? null : reached[bestReached]!;
  const rows = months.map((month, index): MonthRow => {
    const index12 = monthIndex({ year, month: month.month });
    return {
      id: month.month,
      earnings: pay[index]!,
      hours: month.hours,
      shifts: month.shifts,
      previousEarnings: previousPay[index]!,
      isAhead: index12 > todayIndex,
      isCurrent: index12 === todayIndex,
      isBest: index === best,
    };
  });
  return {
    year,
    rows,
    yMax: niceCeiling(Math.max(0, ...pay, ...previousPay)),
    headline: headline(year, rows),
    hasPreviousYear: previousPay.some((p) => p > 0),
  };
}

function headline(year: number, rows: MonthRow[]): MonthsHeadline {
  const total = rows.reduce((sum, r) => sum + r.earnings, 0);
  if (!(total > 0)) return { kind: "noPay", year };
  const best = rows.find((r) => r.isBest);
  if (best) return { kind: "best", month: best.id, amount: best.earnings };
  const paidMonths = rows.filter((r) => r.earnings > 0).length;
  return { kind: "tied", perPaidMonth: total / paidMonths };
}
