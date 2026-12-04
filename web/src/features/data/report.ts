import {
  computeShiftsInRange,
  isNorwegianPublicHolidayDate,
  isoWeekday,
  partitionConflicts,
  resolveJobCurrencyAggregate,
  type PayrollInput,
} from "@payroll";
import type { DateRange } from "./period";

/** A shift in the report. `type` is 0 weekday, 1 Saturday, 2 Sunday or public holiday. */
export type ExportedShift = {
  id: string;
  date: string;
  startTime: string;
  endTime: string;
  type: 0 | 1 | 2;
  jobName: string;
  hours: number;
  baseWage: number;
  supplement: number;
  total: number;
};

export type ShiftReport = {
  generatedAt: Date;
  /** One symbol for every amount in the file, as on iOS. */
  currency: string;
  shifts: ExportedShift[];
};

export function shiftType(dateISO: string): ExportedShift["type"] {
  if (isNorwegianPublicHolidayDate(dateISO)) return 2;
  const weekday = isoWeekday(dateISO);
  return weekday === 7 ? 2 : weekday === 6 ? 1 : 0;
}

/**
 * The shifts of `range` priced by the app's pay engine, conflict losers left out, with
 * recurring shifts expanded (DataSettingsViewModel.fetchExportData).
 */
export function buildShiftReport(input: PayrollInput, range: DateRange, now: Date, timeZone: string): ShiftReport {
  const included = partitionConflicts(computeShiftsInRange(input, range.from, range.to, timeZone)).includedShifts;
  const currency = resolveJobCurrencyAggregate(included, input.jobs, input.settings?.currency ?? "kr", now, timeZone).primary.currency;
  const jobNames = new Map<string, string>();
  for (const job of input.jobs) if (!jobNames.has(job.id)) jobNames.set(job.id, job.name);

  return {
    generatedAt: now,
    currency,
    shifts: included.map(({ shift, computed }) => ({
      id: shift.id,
      date: shift.shift_date,
      startTime: shift.start_time,
      endTime: shift.end_time,
      type: shiftType(shift.shift_date),
      jobName: (shift.job_id != null ? jobNames.get(shift.job_id) : undefined) ?? "",
      hours: computed.paidHours,
      baseWage: computed.basePay,
      supplement: computed.supplementPay,
      total: computed.gross,
    })),
  };
}

export type ReportTotals = { hours: number; base: number; supplement: number; total: number };

const sum = (shifts: ExportedShift[], pick: (shift: ExportedShift) => number) => shifts.reduce((acc, shift) => acc + pick(shift), 0);

export const totalsOf = (shifts: ExportedShift[]): ReportTotals => ({
  hours: sum(shifts, (s) => s.hours),
  base: sum(shifts, (s) => s.baseWage),
  supplement: sum(shifts, (s) => s.supplement),
  total: sum(shifts, (s) => s.total),
});
