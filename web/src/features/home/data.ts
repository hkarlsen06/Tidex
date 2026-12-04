import { computeShiftsForMonth, type PayrollInput, type PricedShift, zonedISODate } from "@payroll";
import { useEffect, useMemo, useState } from "react";
import {
  type JobRow,
  type PayrollAdjustmentRow,
  type RecurringShiftRow,
  type ShiftRow,
  type WageSnapshotRow,
  useEvents,
  useJobs,
  usePayrollAdjustments,
  useRecurringShifts,
  useShifts,
  useWageSnapshots,
} from "@/data/reads";
import { type UserSettings, useUserSettings } from "@/data/settings";

/** The browser's zone. iOS prices in the device zone the same way. */
export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The time now, ticking every `ms` while mounted. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), ms);
    return () => window.clearInterval(timer);
  }, [ms]);
  return now;
}

export type PayrollRows = {
  settings: UserSettings | null;
  jobs: JobRow[];
  snapshots: WageSnapshotRow[];
  shifts: ShiftRow[];
  recurring: RecurringShiftRow[];
  adjustments: PayrollAdjustmentRow[];
};

/** Everything the pay engine reads, undefined until every list has loaded. */
export function usePayrollRows(): PayrollRows | undefined {
  const settings = useUserSettings();
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const shifts = useShifts();
  const recurring = useRecurringShifts();
  const adjustments = usePayrollAdjustments();
  return useMemo(() => {
    if (settings === undefined || !jobs || !snapshots || !shifts || !recurring || !adjustments) return undefined;
    return { settings, jobs, snapshots, shifts, recurring, adjustments };
  }, [settings, jobs, snapshots, shifts, recurring, adjustments]);
}

export { useEvents };

export function payrollInput(rows: PayrollRows): PayrollInput {
  return {
    settings: rows.settings,
    jobs: rows.jobs,
    snapshots: rows.snapshots,
    shifts: rows.shifts,
    recurring: rows.recurring,
  } as PayrollInput;
}

/** A month's priced shifts. Pricing reruns when rows or the month change, not on every tick. */
export function usePricedMonth(rows: PayrollRows | undefined, year: number, month: number, timeZone: string) {
  return useMemo<PricedShift[] | undefined>(
    () => (rows ? computeShiftsForMonth(payrollInput(rows), year, month, timeZone) : undefined),
    [rows, year, month, timeZone],
  );
}

/** Local today (YYYY-MM-DD) and its year and month. */
export function todayIn(timeZone: string, now = Date.now()) {
  const today = zonedISODate(new Date(now), timeZone);
  return { today, year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}
