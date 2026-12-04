import {
  type ConflictAnalysis,
  computeShiftsInRange,
  type PayrollInput,
  type PricedShift,
  partitionConflicts,
} from "@payroll";
import { useEffect, useMemo, useState } from "react";
import { useJobs, useRecurringShifts, useShifts, useWageSnapshots } from "@/data/reads";
import { useUserSettings } from "@/data/settings";
import { todayIn } from "./dates";

export type { PricedShift };

export const browserTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The browser's zone and clock (iOS uses the device's), ticking each minute so "today" and "upcoming" stay right. */
export function useClock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const timeZone = browserTimeZone();
  return { now, timeZone, today: todayIn(timeZone, now) };
}

/** Everything the engine reads, or undefined while any of it loads. */
export function usePayrollInput(): PayrollInput | undefined {
  const settings = useUserSettings();
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const shifts = useShifts();
  const recurring = useRecurringShifts();
  return useMemo(() => {
    if (settings === undefined || !jobs || !snapshots || !shifts || !recurring) return undefined;
    return { settings, jobs, snapshots, shifts, recurring } as PayrollInput;
  }, [settings, jobs, snapshots, shifts, recurring]);
}

export type PricedRange = {
  /** Every stored shift and recurring occurrence from start to end, priced, in date and start order. */
  shifts: PricedShift[];
  /** Overlaps among them; `excludedIds` stay out of totals. */
  analysis: ConflictAnalysis;
  /** The shifts that count toward totals. */
  included: PricedShift[];
};

/** The engine's prices for `start`...`end` (it reads the whole ISO weeks around them for overtime). */
export function usePricedRange(start: string, end: string): PricedRange | undefined {
  const input = usePayrollInput();
  const timeZone = browserTimeZone();
  return useMemo(() => {
    if (!input) return undefined;
    const shifts = computeShiftsInRange(input, start, end, timeZone);
    const { includedShifts, analysis } = partitionConflicts(shifts);
    return { shifts, analysis, included: includedShifts };
  }, [input, start, end, timeZone]);
}

/** Headline pay as iOS shows it: after tax when the shift's job has tax on, else gross. */
export { shiftGrossPay, shiftNetPay } from "@payroll";
