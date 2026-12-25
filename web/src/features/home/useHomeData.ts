import { computeShiftsForMonth, previousYearMonth, type PricedShift, type YearMonth, zonedISODate } from "@payroll";
import { useMemo } from "react";
import { type EventRow, type JobRow, useJobs, useWageSnapshots, type WageSnapshotRow } from "@/data/reads";
import { monthBounds } from "@/features/month/store";
import { payrollInput, type PayrollRows, usePricedMonth } from "./data";
import { useEvents } from "@/data/reads";
import { type FeaturedItem, type HomePay, homePay, laterMonths, selectFeatured } from "./model";

export type HomeData = HomePay & {
  displayYM: YearMonth;
  isViewingCurrentMonth: boolean;
  featured: FeaturedItem<EventRow> | null;
  /** The displayed month's priced shifts. */
  monthShifts: PricedShift[];
  hasAnyShifts: boolean;
};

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
  const { year, month: monthNumber } = displayYM;
  const isViewingCurrentMonth = zonedISODate(new Date(now), timeZone).slice(0, 7) === `${year}-${String(monthNumber).padStart(2, "0")}`;
  const month = usePricedMonth(rows, displayYM.year, displayYM.month, timeZone);
  const previousMonth = usePricedMonth(rows, prev.year, prev.month, timeZone);
  const earlierMonth = usePricedMonth(rows, earlier.year, earlier.month, timeZone);
  const later = useMemo(
    () =>
      rows &&
      laterMonths({ year, month: monthNumber }, isViewingCurrentMonth).map((ym) => computeShiftsForMonth(payrollInput(rows), ym.year, ym.month, timeZone)),
    [rows, year, monthNumber, isViewingCurrentMonth, timeZone],
  );

  return useMemo(() => {
    if (!rows || !events || !month || !previousMonth || !earlierMonth || !later) return undefined;
    const { start, end } = monthBounds(displayYM.year, displayYM.month);
    const monthEvents = events.filter((e) => overlaps(e, start, end));

    return {
      displayYM,
      isViewingCurrentMonth,
      ...homePay({ ...rows, months: { earlier: earlierMonth, previous: previousMonth, current: month, later }, displayYM, now, timeZone }),
      featured: selectFeatured(month, monthEvents, isViewingCurrentMonth, now, timeZone),
      monthShifts: month,
      hasAnyShifts: rows.shifts.length > 0 || rows.recurring.length > 0,
    };
  }, [rows, events, month, previousMonth, earlierMonth, later, isViewingCurrentMonth, displayYM, now, timeZone]);
}
