import { payrollTaxSettingsFromShifts } from "./adjustments";
import { type JobCurrencyAggregate, resolveJobCurrencyAggregate, shiftsInCurrency } from "./currencyAggregate";
import { formatYMD, previousYearMonth } from "./dates";
import { partitionConflicts, type PricedShift, shiftGrossPay } from "./engine";
import type { PayJobRow, PaySettingsRow, PaySnapshotRow } from "./rows";
import { toWageSnapshot } from "./snapshots";
import type { PayoutTaxSettings } from "./tax";
import { type ShiftTotals, shiftNetInMonth, summarizeShiftTotals } from "./totals";

// Stats figures. Port of MonthlyEarningsChange (MonthlyEarningsChangeBadge.swift) and the
// month figures of StatsService.computeStats.

type ChangeOptions = {
  halfTaxMonth: number | null;
  currentMonth: number;
  previousMonth: number;
  now: Date;
  timeZone: string;
};

/** Percent change in gross shift pay from the previous month, or null when that month has no pay. */
export function monthlyEarningsChangePercent(
  currentShifts: PricedShift[],
  previousShifts: PricedShift[],
  options: ChangeOptions,
): number | null {
  const totals = (shifts: PricedShift[], earningsMonth: number) =>
    summarizeShiftTotals(shifts, {
      halfTaxMonth: options.halfTaxMonth,
      earningsMonth,
      now: options.now,
      timeZone: options.timeZone,
    }).gross;
  const current = totals(currentShifts, options.currentMonth);
  const previous = totals(previousShifts, options.previousMonth);
  return previous > 0 ? ((current - previous) / previous) * 100 : null;
}

/**
 * Home's and Stats' month-over-month change: conflicts dropped from both months, both compared
 * in the current month's primary currency. Adjustments stay out.
 */
export function monthlyEarningsChange(
  monthShifts: PricedShift[],
  previousMonthShifts: PricedShift[],
  jobs: PayJobRow[],
  fallbackCurrency: string,
  options: ChangeOptions,
): number | null {
  const current = partitionConflicts(monthShifts).includedShifts;
  const previous = partitionConflicts(previousMonthShifts).includedShifts;
  const currency = resolveJobCurrencyAggregate(current, jobs, fallbackCurrency, options.now, options.timeZone).primary
    .currency;
  return monthlyEarningsChangePercent(
    shiftsInCurrency(current, currency, jobs, fallbackCurrency),
    shiftsInCurrency(previous, currency, jobs, fallbackCurrency),
    options,
  );
}

/**
 * Pay of the shifts that have ended, while the month also has shifts on later days and some pay
 * is already earned. Null otherwise.
 */
export function earnedSoFar(totals: ShiftTotals, afterTax: boolean, plannedShiftCount: number): number | null {
  const amount = afterTax ? totals.net : totals.gross;
  const earned = afterTax ? totals.completedNet : totals.completedGross;
  return plannedShiftCount > 0 && earned > 0 && earned !== amount ? earned : null;
}

/** A shift's pay in the screen's basis, after tax with the deduction of the month it is worked in. */
export function payInBasis(shift: PricedShift, afterTax: boolean, halfTaxMonth: number | null): number {
  const month = Number(shift.shift.shift_date.slice(5, 7));
  if (!afterTax || !Number.isInteger(month)) return shiftGrossPay(shift);
  return shiftNetInMonth(shift, month, halfTaxMonth);
}

/** The month's goal: its own override when above 0, else the standing goal when above 0. */
export function effectiveMonthlyGoal(settings: PaySettingsRow | null, year: number, month: number): number | null {
  const override = settings?.monthly_goals_by_month?.[formatYMD(year, month, 1).slice(0, 7)];
  if (override != null && override > 0) return override;
  const baseline = settings?.monthly_goal;
  return baseline != null && baseline > 0 ? baseline : null;
}

export type MonthStats = {
  aggregate: JobCurrencyAggregate;
  /** The month's shifts in the primary currency, without conflicts. */
  primaryShifts: PricedShift[];
  totals: ShiftTotals;
  previousTotals: ShiftTotals;
  /** Hours of every shift that counts, in any currency. */
  totalHours: number;
  previousTotalHours: number;
  shiftCount: number;
  previousShiftCount: number;
  /** Whether figures show after tax, and the rate shown. */
  tax: PayoutTaxSettings;
  earnedSoFar: number | null;
  percentageChange: number | null;
};

export type MonthStatsInput = {
  /** The month's priced shifts, only the job's when `jobId` is set. */
  monthShifts: PricedShift[];
  previousMonthShifts: PricedShift[];
  /** The year's shifts without conflicts. A month without shifts takes its tax basis from them. */
  yearShifts: PricedShift[];
  snapshots: PaySnapshotRow[];
  settings: PaySettingsRow | null;
  jobs: PayJobRow[];
  year: number;
  month: number;
  jobId?: string | null;
  now: Date;
  timeZone: string;
};

/** The month figures the Stats screen shows. */
export function monthStats(input: MonthStatsInput): MonthStats {
  const { jobs, now, timeZone } = input;
  const included = partitionConflicts(input.monthShifts).includedShifts;
  const previousIncluded = partitionConflicts(input.previousMonthShifts).includedShifts;
  const fallbackCurrency = input.settings?.currency ?? "kr";
  const aggregateJobs = input.jobId == null ? jobs : jobs.filter((job) => job.id === input.jobId);
  const aggregate = resolveJobCurrencyAggregate(included, aggregateJobs, fallbackCurrency, now, timeZone);
  const currency = aggregate.primary.currency;
  const primaryShifts = shiftsInCurrency(included, currency, jobs, fallbackCurrency);
  const primaryPrevious = shiftsInCurrency(previousIncluded, currency, jobs, fallbackCurrency);
  const halfTaxMonth = input.settings?.half_tax_month ?? null;
  const previousMonth = previousYearMonth({ year: input.year, month: input.month }).month;
  const summarize = (shifts: PricedShift[], earningsMonth: number) =>
    summarizeShiftTotals(shifts, { halfTaxMonth, earningsMonth, now, timeZone });
  const totals = summarize(primaryShifts, input.month);
  const hours = (shifts: PricedShift[]) => shifts.reduce((sum, shift) => sum + shift.computed.paidHours, 0);

  const tax: PayoutTaxSettings =
    included.length === 0
      ? payrollTaxSettingsFromShifts(
          shiftsInCurrency(input.yearShifts, currency, jobs, fallbackCurrency),
          formatYMD(input.year, input.month, 1),
          input.snapshots.filter((row) => row.deleted_at == null).map(toWageSnapshot),
          jobs,
          input.jobId ?? aggregate.primary.jobId,
        )
      : {
          enabled: aggregate.primary.hasTaxEnabled,
          percentage: primaryShifts[0]?.taxPercentage ?? input.monthShifts[0]?.taxPercentage ?? 0,
        };

  return {
    aggregate,
    primaryShifts,
    totals,
    previousTotals: summarize(primaryPrevious, previousMonth),
    totalHours: hours(included),
    previousTotalHours: hours(previousIncluded),
    shiftCount: included.length,
    previousShiftCount: previousIncluded.length,
    tax,
    earnedSoFar: earnedSoFar(totals, tax.enabled, aggregate.primary.plannedShiftCount),
    percentageChange: monthlyEarningsChangePercent(primaryShifts, primaryPrevious, {
      halfTaxMonth,
      currentMonth: input.month,
      previousMonth,
      now,
      timeZone,
    }),
  };
}

/** Pay per paid hour on the Stats screens (StatsLattice+Building, StatsYearLattice.perHour). Null without pay or hours. */
export function payPerPaidHour(pay: number, paidHours: number): number | null {
  return pay > 0 && paidHours > 0 ? pay / paidHours : null;
}
