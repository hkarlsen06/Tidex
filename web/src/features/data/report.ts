import {
  computeShiftsInRange,
  isNorwegianPublicHolidayDate,
  isoWeekday,
  partitionConflicts,
  resolveJobCurrencyAggregate,
  shiftsInCurrency,
  type PayrollInput,
  type PricedShift,
} from "@payroll";
import { jobFilter } from "@/features/stats/compute";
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
  /** The currency of the shift's job. */
  currency: string;
};

export type ShiftReport = {
  generatedAt: Date;
  /** The main currency. The pay figures at the top of the PDF are in it. */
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
 * recurring shifts expanded (DataSettingsViewModel.fetchExportData). With `jobId`, only that job's
 * shifts, in its currency: Stats exports the job its filter shows.
 */
export function buildShiftReport(input: PayrollInput, range: DateRange, now: Date, timeZone: string, jobId: string | null = null): ShiftReport {
  // Overlaps are resolved against every job first, as Stats does, so the file has the shifts the
  // job's Stats page counts.
  const keep = jobFilter(input.jobs, jobId);
  const included = partitionConflicts(computeShiftsInRange(input, range.from, range.to, timeZone)).includedShifts.filter(({ shift }) => keep(shift));
  const fallback = input.settings?.currency ?? "kr";
  const currency =
    input.jobs.find((job) => job.id === jobId)?.currency ?? resolveJobCurrencyAggregate(included, input.jobs, fallback, now, timeZone).primary.currency;
  const currencies = currencyOfEach(included, input.jobs, fallback);
  const jobNames = new Map<string, string>();
  for (const job of input.jobs) if (!jobNames.has(job.id)) jobNames.set(job.id, job.name);

  return {
    generatedAt: now,
    currency,
    shifts: included.map((priced) => {
      const { shift, computed } = priced;
      return {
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
        currency: currencies.get(priced) ?? fallback,
      };
    }),
  };
}

/**
 * Each shift's currency by the pay engine's rule: its job's, the default job's when it has no
 * job, then the settings currency.
 */
function currencyOfEach(shifts: PricedShift[], jobs: PayrollInput["jobs"], fallback: string): Map<PricedShift, string> {
  const found = new Map<PricedShift, string>();
  for (const currency of new Set([...jobs.map((job) => job.currency ?? fallback), fallback])) {
    for (const shift of shiftsInCurrency(shifts, currency, jobs, fallback)) found.set(shift, currency);
  }
  return found;
}

export type ReportTotals = { hours: number; base: number; supplement: number; total: number };

const sum = (shifts: ExportedShift[], pick: (shift: ExportedShift) => number) => shifts.reduce((acc, shift) => acc + pick(shift), 0);

export const totalsOf = (shifts: ExportedShift[]): ReportTotals => ({
  hours: sum(shifts, (s) => s.hours),
  base: sum(shifts, (s) => s.baseWage),
  supplement: sum(shifts, (s) => s.supplement),
  total: sum(shifts, (s) => s.total),
});

export type CurrencyTotals = ReportTotals & { currency: string };

/**
 * One total per currency that has shifts, the main currency first
 * (ExportResponse.totalsByCurrency). Amounts in different currencies are never added together.
 */
export function totalsByCurrency(report: ShiftReport): CurrencyTotals[] {
  const totals = [...new Set([report.currency, ...report.shifts.map((shift) => shift.currency)])].flatMap((currency) => {
    const paid = report.shifts.filter((shift) => shift.currency === currency);
    return paid.length === 0 ? [] : [{ currency, ...totalsOf(paid) }];
  });
  return totals.length > 0 ? totals : [{ currency: report.currency, ...totalsOf([]) }];
}
