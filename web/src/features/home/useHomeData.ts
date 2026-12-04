import {
  earningsTotals,
  type JobCurrencyAggregate,
  monthlyEarningsChange,
  nextYearMonth,
  payoutCardVariantsByCurrency,
  type PayoutCardCurrencyVariant,
  previousYearMonth,
  type PricedShift,
  type YearMonth,
  zonedISODate,
} from "@payroll";
import { useMemo } from "react";
import { type EventRow, type JobRow, useJobs, useWageSnapshots, type WageSnapshotRow } from "@/data/reads";
import { monthBounds } from "@/features/month/store";
import { type PayrollRows, useEvents, usePricedMonth } from "./data";
import { fallbackPayout, type FeaturedItem, type HomePayout, selectFeatured } from "./model";

export type TotalFigures = {
  gross: number;
  /** Null when the month's main currency has no tax. */
  net: number | null;
  completedGross: number;
  completedNet: number | null;
  shiftCount: number;
  plannedCount: number;
  taxEnabled: boolean;
  currency: string;
  /** Percent change in gross from the previous month, null when that month earned nothing. */
  change: number | null;
  aggregate: JobCurrencyAggregate;
};

export type HomeData = {
  displayYM: YearMonth;
  isViewingCurrentMonth: boolean;
  total: TotalFigures;
  payout: HomePayout;
  /** This month's payouts already paid, latest first, for "See previous". */
  previousPayout: HomePayout | null;
  featured: FeaturedItem<EventRow> | null;
  /** The displayed month's priced shifts. */
  monthShifts: PricedShift[];
  /** Every priced shift a payout on this page can pay: two months back to one ahead. */
  payoutShifts: PricedShift[];
  hasAnyShifts: boolean;
};

const withTitle = (variant: PayoutCardCurrencyVariant): HomePayout => ({
  ...variant,
  usesDefaultTitle: variant.jobName === null,
});

/** Jobs that are neither archived nor deleted. */
export const activeJobs = (jobs: readonly JobRow[]) => jobs.filter((j) => j.archived_at == null && j.deleted_at == null);

/** A job is set up for pay once it has a baseline wage (a snapshot without a start date). */
export const hasBaselineWage = (jobId: string, snapshots: readonly WageSnapshotRow[]) =>
  snapshots.some((s) => s.job_id === jobId && s.from_date == null && s.deleted_at == null);

/**
 * WorkSetupStatusService: Home asks for a job until the default active job (else the first) has
 * a baseline wage.
 */
export function needsWorkSetup(jobs: readonly JobRow[], snapshots: readonly WageSnapshotRow[]): boolean {
  const active = activeJobs(jobs);
  const job = active.find((j) => j.is_default) ?? active[0];
  return !job || !hasBaselineWage(job.id, snapshots);
}

/** Whether the Schedule and Add screens show the work-setup placeholder; undefined until the rows load. */
export function useNeedsWorkSetup(): boolean | undefined {
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  return jobs && snapshots ? needsWorkSetup(jobs, snapshots) : undefined;
}

function overlaps(event: EventRow, start: string, end: string) {
  return event.start_date <= end && event.end_date >= start;
}

/**
 * Everything Home shows for the displayed month, priced by the shared engine. `now` should move
 * in coarse steps (the payout and totals only change when a shift ends or a day turns).
 */
export function useHomeData(
  rows: PayrollRows | undefined,
  displayYM: YearMonth,
  now: number,
  timeZone: string,
): HomeData | undefined {
  const events = useEvents();
  const prev = previousYearMonth(displayYM);
  const earlier = previousYearMonth(prev);
  const next = nextYearMonth(displayYM);
  const month = usePricedMonth(rows, displayYM.year, displayYM.month, timeZone);
  const previousMonth = usePricedMonth(rows, prev.year, prev.month, timeZone);
  const earlierMonth = usePricedMonth(rows, earlier.year, earlier.month, timeZone);
  const nextMonth = usePricedMonth(rows, next.year, next.month, timeZone);

  return useMemo(() => {
    if (!rows || !events || !month || !previousMonth || !earlierMonth || !nextMonth) return undefined;
    const at = new Date(now);
    const { settings, jobs, snapshots, adjustments } = rows;
    const fallbackCurrency = settings?.currency ?? "kr";
    const halfTaxMonth = settings?.half_tax_month ?? null;
    const today = zonedISODate(at, timeZone);
    const isViewingCurrentMonth = today.slice(0, 7) === `${displayYM.year}-${String(displayYM.month).padStart(2, "0")}`;

    const earnings = earningsTotals([{ month: displayYM.month, shifts: month }], jobs, fallbackCurrency, halfTaxMonth, at, timeZone);
    const primary = earnings.aggregate.primary;
    const taxEnabled = primary.hasTaxEnabled;
    const total: TotalFigures = {
      gross: earnings.totals.gross,
      net: taxEnabled ? earnings.totals.net : null,
      completedGross: earnings.totals.completedGross,
      completedNet: taxEnabled ? earnings.totals.completedNet : null,
      shiftCount: primary.shiftCount,
      plannedCount: primary.plannedShiftCount,
      taxEnabled,
      currency: primary.currency,
      change: monthlyEarningsChange(month, previousMonth, jobs, fallbackCurrency, {
        halfTaxMonth,
        currentMonth: displayYM.month,
        previousMonth: prev.month,
        now: at,
        timeZone,
      }),
      aggregate: earnings.aggregate,
    };

    const payoutShifts = [...earlierMonth, ...previousMonth, ...month, ...nextMonth];
    // A web account may have no settings row yet; it pays on the defaults, like a new iOS install.
    const payoutInput = { shifts: payoutShifts, adjustments, snapshots, settings: settings ?? {}, jobs, displayYM, now: at, timeZone };
    const primaryPayout = payoutCardVariantsByCurrency(payoutInput)[0];
    const payout = primaryPayout
      ? withTitle(primaryPayout)
      : fallbackPayout({ displayYM, previousMonthShifts: previousMonth, adjustments, snapshots, settings, jobs, now: at, timeZone });
    const previous = payoutCardVariantsByCurrency(payoutInput, "previousPassed")[0];

    const { start, end } = monthBounds(displayYM.year, displayYM.month);
    const monthEvents = events.filter((e) => overlaps(e, start, end));

    return {
      displayYM,
      isViewingCurrentMonth,
      total,
      payout,
      previousPayout: previous ? withTitle(previous) : null,
      featured: selectFeatured(month, monthEvents, isViewingCurrentMonth, now, timeZone),
      monthShifts: month,
      payoutShifts,
      hasAnyShifts: rows.shifts.length > 0 || rows.recurring.length > 0,
    };
  }, [rows, events, month, previousMonth, earlierMonth, nextMonth, displayYM, now, timeZone]);
}
