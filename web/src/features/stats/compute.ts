import {
  computeShiftsForMonth,
  formatYMD,
  monthStats,
  partitionConflicts,
  payInBasis,
  type PayrollInput,
  payrollTaxSettingsFromShifts,
  type PaySnapshotRow,
  type PricedShift,
  previousYearMonth,
  resolveJobCurrencyAggregate,
  shiftGrossPay,
  shiftsInCurrency,
  summarizeShiftTotals,
  toWageSnapshot,
  zonedWallClock,
} from "@payroll";
import { daysInMonthOf } from "./lattice";
import type {
  DailyCumulative,
  DayStats,
  EmploymentData,
  EmploymentMonthly,
  MonthlyIncome,
  StatsData,
  TaxSettings,
  Today,
  YearMonthStats,
  YearStatsData,
  YearToDate,
} from "./types";

// The figures behind the Stats screen. Port of StatsService.computeStats and computeYearStats
// (StatsService.swift). Pay comes from the shared engine; this file only sums it by day and month.

export function todayIn(now: Date, timeZone: string): Today {
  const { year, month, day } = zonedWallClock(now, timeZone);
  return { year, month, day };
}

const monthOf = (shift: PricedShift) => Number(shift.shift.shift_date.slice(5, 7));
const dayOf = (shift: PricedShift) => Number(shift.shift.shift_date.slice(8, 10));

/** Whether a row belongs to the filtered job: its own rows, plus rows with no job when it is the default job. */
export function jobFilter(jobs: PayrollInput["jobs"], jobId: string | null): (row: { job_id?: string | null }) => boolean {
  if (jobId === null) return () => true;
  const defaultJob = jobs.find((job) => job.deleted_at == null && job.archived_at == null && job.is_default);
  const legacy = defaultJob?.id === jobId;
  return (row) => row.job_id === jobId || (legacy && row.job_id == null);
}

/**
 * The priced shifts a page counts: without excluded overlaps, then only the filtered job's. In
 * that order, or an overlap with another job would go unseen and the shift would count here while
 * the month total leaves it out.
 */
function countedShifts(priced: PricedShift[], jobs: PayrollInput["jobs"], jobId: string | null): PricedShift[] {
  const keep = jobFilter(jobs, jobId);
  return partitionConflicts(priced).includedShifts.filter((shift) => keep(shift.shift));
}

export type FullYear = {
  year: number;
  /** The counted shifts of each month. */
  shiftsByMonth: Map<number, PricedShift[]>;
  /** The counted shifts of the whole year. */
  includedShifts: PricedShift[];
};

/** Every month of the year priced, like `computeFullYearPayrollData`, then narrowed to the job. */
export function computeFullYear(input: PayrollInput, year: number, timeZone: string, jobId: string | null): FullYear {
  const shiftsByMonth = new Map<number, PricedShift[]>();
  for (let month = 1; month <= 12; month++) {
    shiftsByMonth.set(month, countedShifts(computeShiftsForMonth(input, year, month, timeZone), input.jobs, jobId));
  }
  return { year, shiftsByMonth, includedShifts: [...shiftsByMonth.values()].flat() };
}

type ComputeInput = {
  /** Every job's rows. An overlap with another job decides whether a shift counts. */
  payroll: PayrollInput;
  year: number;
  month: number;
  jobId: string | null;
  now: Date;
  timeZone: string;
  /** The year's counted shifts for the same job, shared with the year page. */
  fullYear?: FullYear;
};

export function computeStats(input: ComputeInput): StatsData {
  const { payroll, year, month, jobId, now, timeZone } = input;
  const { jobs, settings } = payroll;
  const snapshots = payroll.snapshots.filter(jobFilter(jobs, jobId));
  const fallbackCurrency = settings?.currency ?? "kr";
  const halfTaxMonth = settings?.half_tax_month ?? null;
  const fullYear = input.fullYear ?? computeFullYear(payroll, year, timeZone, jobId);
  const previous = previousYearMonth({ year, month });

  const monthShifts = fullYear.shiftsByMonth.get(month) ?? [];
  const previousMonthShifts =
    previous.year === year
      ? (fullYear.shiftsByMonth.get(previous.month) ?? [])
      : countedShifts(computeShiftsForMonth(payroll, previous.year, previous.month, timeZone), jobs, jobId);

  const stats = monthStats({
    monthShifts,
    previousMonthShifts,
    yearShifts: fullYear.includedShifts,
    snapshots,
    settings,
    jobs,
    year,
    month,
    jobId,
    now,
    timeZone,
  });
  const currency = stats.aggregate.primary.currency;
  const previousPrimary = shiftsInCurrency(previousMonthShifts, currency, jobs, fallbackCurrency);
  const primaryYear = shiftsInCurrency(fullYear.includedShifts, currency, jobs, fallbackCurrency);
  const pay = (shift: PricedShift) => payInBasis(shift, stats.tax.enabled, halfTaxMonth);

  return {
    focusMonth: { year, month },
    tax: stats.tax,
    currentMonth: {
      totalEarnings: stats.totals.gross,
      totalEarningsNet: stats.totals.net,
      totalHours: stats.totalHours,
      shiftCount: stats.shiftCount,
    },
    earnedSoFar: stats.earnedSoFar,
    currencyAggregate: stats.aggregate,
    lastMonth: {
      totalEarnings: stats.previousTotals.gross,
      totalEarningsNet: stats.previousTotals.net,
      totalHours: stats.previousTotalHours,
      shiftCount: stats.previousShiftCount,
    },
    percentageChange: stats.percentageChange,
    thisMonthCumulative: buildCumulativeData({
      currentMonthShifts: stats.primaryShifts,
      previousMonthShifts: previousPrimary,
      targetYear: year,
      targetMonth: month,
      previousMonth: previous.month,
      today: todayIn(now, timeZone),
      pay,
    }),
    days: buildDayStats({ primaryShifts: stats.primaryShifts, includedShifts: monthShifts, year, month, pay }),
    employment: buildEmploymentData(year, fullYear.includedShifts, snapshots),
    yearlyIncome: buildYearlyIncomeData(year, primaryYear, pay),
  };
}

/** Cumulative pay per day for the month and the month before. */
export function buildCumulativeData(input: {
  currentMonthShifts: PricedShift[];
  previousMonthShifts: PricedShift[];
  targetYear: number;
  targetMonth: number;
  previousMonth: number;
  today: Today;
  pay: (shift: PricedShift) => number;
}): DailyCumulative[] {
  const { targetYear, targetMonth, today, pay } = input;
  const daysInCurrent = daysInMonthOf(targetYear, targetMonth);
  const previousYear = targetMonth === 1 ? targetYear - 1 : targetYear;
  const daysInPrevious = daysInMonthOf(previousYear, input.previousMonth);
  const isCurrentSelection = targetYear === today.year && targetMonth === today.month;
  // Today's day number, or the end of the month when viewing another month.
  const todayDay = isCurrentSelection ? today.day : daysInCurrent;

  const perDay = (shifts: PricedShift[]) => {
    const map = new Map<number, number>();
    for (const shift of shifts) map.set(dayOf(shift), (map.get(dayOf(shift)) ?? 0) + pay(shift));
    return map;
  };
  const currentPerDay = perDay(input.currentMonthShifts);
  const previousPerDay = perDay(input.previousMonthShifts);

  const data: DailyCumulative[] = [];
  let current = 0;
  let previous = 0;
  for (let day = 1; day <= daysInCurrent; day++) {
    current += currentPerDay.get(day) ?? 0;
    if (day <= daysInPrevious) previous += previousPerDay.get(day) ?? 0;
    // A finished month ends on the previous month's whole total, so a longer previous month
    // folds its remaining days into the last point. The running month compares the same day.
    if (day === daysInCurrent && daysInPrevious > daysInCurrent && !isCurrentSelection) {
      for (let extra = day + 1; extra <= daysInPrevious; extra++) previous += previousPerDay.get(extra) ?? 0;
    }
    data.push({ day, currentMonth: current, lastMonth: previous, isToday: isCurrentSelection && day === todayDay, isFuture: day > todayDay });
  }
  return data;
}

/** One entry per day of the month. `includedShifts` holds every currency, so those it has beyond `primaryShifts` are paid in another. */
export function buildDayStats(input: {
  primaryShifts: PricedShift[];
  includedShifts: PricedShift[];
  year: number;
  month: number;
  pay: (shift: PricedShift) => number;
}): DayStats[] {
  const dayCount = daysInMonthOf(input.year, input.month);
  const earnings = Array<number>(dayCount).fill(0);
  const hours = Array<number>(dayCount).fill(0);
  const primaryCounts = Array<number>(dayCount).fill(0);
  const allCounts = Array<number>(dayCount).fill(0);
  const indexOf = (shift: PricedShift) => {
    const day = dayOf(shift);
    return day >= 1 && day <= dayCount ? day - 1 : null;
  };
  for (const shift of input.primaryShifts) {
    const index = indexOf(shift);
    if (index === null) continue;
    earnings[index]! += input.pay(shift);
    hours[index]! += shift.computed.paidHours;
    primaryCounts[index]! += 1;
  }
  for (const shift of input.includedShifts) {
    const index = indexOf(shift);
    if (index !== null) allCounts[index]! += 1;
  }
  return Array.from({ length: dayCount }, (_, index) => ({
    day: index + 1,
    earnings: earnings[index]!,
    hours: hours[index]!,
    shifts: primaryCounts[index]!,
    otherCurrencyShifts: Math.max(allCounts[index]! - primaryCounts[index]!, 0),
  }));
}

/** Hours worked against a full-time month of weekdays, 37.5 h a week with break deduction and 40 h without. */
export function buildEmploymentData(focusYear: number, shifts: PricedShift[], snapshots: PaySnapshotRow[]): EmploymentData {
  const live = snapshots.filter((row) => row.deleted_at == null);
  const baseline = live.find((row) => row.from_date == null) ?? live[0];
  const fullTimeHoursPerWeek = (baseline?.break_enabled ?? true) ? 37.5 : 40;

  const hoursPerMonth = new Map<number, number>();
  const monthsWithShifts = new Set<number>();
  for (const shift of shifts) {
    const month = monthOf(shift);
    monthsWithShifts.add(month);
    if (shift.shift.shift_date.startsWith(`${focusYear}-`)) {
      hoursPerMonth.set(month, (hoursPerMonth.get(month) ?? 0) + shift.computed.paidHours);
    }
  }

  const monthlyData: EmploymentMonthly[] = [];
  let yearlySum = 0;
  let countedMonths = 0;
  for (let month = 1; month <= 12; month++) {
    // A full-time month is its weekdays at a fifth of the weekly hours, so working every
    // weekday shows 100% whether the month has 20 or 23 of them.
    const fullTimeHours = (weekdaysIn(focusYear, month) * fullTimeHoursPerWeek) / 5;
    const percentage = fullTimeHours > 0 ? ((hoursPerMonth.get(month) ?? 0) / fullTimeHours) * 100 : 0;
    const hasShifts = monthsWithShifts.has(month);
    monthlyData.push({ monthNumber: month, year: focusYear, averagePercentage: Math.round(percentage * 10) / 10, hasShifts });
    if (hasShifts && fullTimeHours > 0) {
      yearlySum += percentage;
      countedMonths += 1;
    }
  }
  return {
    monthlyData,
    yearlyAverage: countedMonths > 0 ? Math.round((yearlySum / countedMonths) * 10) / 10 : null,
    fullTimeHoursPerWeek,
  };
}

function weekdaysIn(year: number, month: number): number {
  let count = 0;
  for (let day = 1; day <= daysInMonthOf(year, month); day++) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

function buildYearlyIncomeData(year: number, shifts: PricedShift[], pay: (shift: PricedShift) => number): MonthlyIncome[] {
  const earnings = new Map<number, number>();
  const hours = new Map<number, number>();
  const counts = new Map<number, number>();
  for (const shift of shifts) {
    const month = monthOf(shift);
    if (!(month >= 1 && month <= 12)) continue;
    earnings.set(month, (earnings.get(month) ?? 0) + pay(shift));
    hours.set(month, (hours.get(month) ?? 0) + shift.computed.paidHours);
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return Array.from({ length: 12 }, (_, i) => ({
    monthNumber: i + 1,
    year,
    earnings: earnings.get(i + 1) ?? 0,
    hours: hours.get(i + 1) ?? 0,
    shifts: counts.get(i + 1) ?? 0,
  }));
}

// MARK: Year

type YearInput = Omit<ComputeInput, "month" | "fullYear"> & { fullYear?: FullYear; previousYear?: FullYear };

/** One year of Stats: the primary currency is resolved over the focus year, and the previous year uses it too. */
export function computeYearStats(input: YearInput): YearStatsData {
  const { payroll, year, jobId, now, timeZone } = input;
  const { jobs, settings } = payroll;
  const snapshots = payroll.snapshots.filter(jobFilter(jobs, jobId));
  const fallbackCurrency = settings?.currency ?? "kr";
  const halfTaxMonth = settings?.half_tax_month ?? null;
  const focus = input.fullYear ?? computeFullYear(payroll, year, timeZone, jobId);
  const previous = input.previousYear ?? computeFullYear(payroll, year - 1, timeZone, jobId);
  const aggregateJobs = jobId === null ? jobs : jobs.filter((job) => job.id === jobId);
  const aggregate = resolveJobCurrencyAggregate(focus.includedShifts, aggregateJobs, fallbackCurrency, now, timeZone);
  const primary = (shifts: PricedShift[]) => shiftsInCurrency(shifts, aggregate.primary.currency, jobs, fallbackCurrency);
  const primaryFocus = primary(focus.includedShifts);
  const primaryPrevious = primary(previous.includedShifts);

  const tax: TaxSettings =
    focus.includedShifts.length === 0
      ? payrollTaxSettingsFromShifts(
          [],
          formatYMD(year, 1, 1),
          snapshots.filter((row) => row.deleted_at == null).map(toWageSnapshot),
          jobs,
          jobId ?? aggregate.primary.jobId,
        )
      : {
          enabled: aggregate.primary.hasTaxEnabled,
          percentage: primaryFocus[0]?.taxPercentage ?? focus.includedShifts[0]?.taxPercentage ?? 0,
        };

  return {
    year,
    tax,
    months: yearMonthStats(primaryFocus, focus.includedShifts, halfTaxMonth, now, timeZone),
    previousMonths: yearMonthStats(primaryPrevious, previous.includedShifts, halfTaxMonth, now, timeZone),
    currencyAggregate: aggregate,
    toDate: yearToDate(year, primaryFocus, primaryPrevious, todayIn(now, timeZone)),
    employment: buildEmploymentData(year, focus.includedShifts, snapshots),
  };
}

/** Before-tax pay through today in the running year and through the same date a year earlier, null for any other year. */
export function yearToDate(year: number, focus: PricedShift[], previous: PricedShift[], today: Today): YearToDate | null {
  if (today.year !== year) return null;
  const through = (shifts: PricedShift[], cutoffYear: number, day: number) => {
    const cutoff = formatYMD(cutoffYear, today.month, day);
    return shifts.filter((shift) => shift.shift.shift_date <= cutoff).reduce((sum, shift) => sum + shiftGrossPay(shift), 0);
  };
  // 29 February has no match a year earlier, so it compares with 28 February.
  const previousDay = today.month === 2 && today.day === 29 ? 28 : today.day;
  return { focus: through(focus, year, today.day), previous: through(previous, year - 1, previousDay) };
}

/** Twelve months, January first. Pay comes from `primary` and hours and shift counts from `included`, which holds every currency. */
function yearMonthStats(
  primary: PricedShift[],
  included: PricedShift[],
  halfTaxMonth: number | null,
  now: Date,
  timeZone: string,
): YearMonthStats[] {
  const group = (shifts: PricedShift[]) => {
    const byMonth = new Map<number, PricedShift[]>();
    for (const shift of shifts) {
      const month = monthOf(shift);
      if (month >= 1 && month <= 12) byMonth.set(month, [...(byMonth.get(month) ?? []), shift]);
    }
    return byMonth;
  };
  const primaryByMonth = group(primary);
  const includedByMonth = group(included);
  return Array.from({ length: 12 }, (_, i) => {
    const month = i + 1;
    const monthPrimary = primaryByMonth.get(month) ?? [];
    const monthIncluded = includedByMonth.get(month) ?? [];
    const totals = summarizeShiftTotals(monthPrimary, { halfTaxMonth, earningsMonth: month, now, timeZone });
    return {
      month,
      earnings: monthPrimary.reduce((sum, s) => sum + shiftGrossPay(s), 0),
      earningsNet: totals.net,
      earningsHours: monthPrimary.reduce((sum, s) => sum + s.computed.paidHours, 0),
      hours: monthIncluded.reduce((sum, s) => sum + s.computed.paidHours, 0),
      shifts: monthIncluded.length,
    };
  });
}
