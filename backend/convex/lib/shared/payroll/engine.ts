import { generateVirtualShiftsForMonth } from "../recurring/utils";
import { applyWeeklyOvertime, computeShift } from "./calc";
import { compareCodeUnits, conflictAnalysis, type ConflictAnalysis } from "./conflicts";
import {
  addDays,
  isValidISODate,
  isoWeekMonday,
  monthEnd,
  monthStart,
  monthsInRange,
} from "./dates";
import { payoutScheduleFor, payWindowForDate } from "./payPeriod";
import { PRESET_SUPPLEMENT_RULES } from "./presets";
import type { PayrollInput, PayRecurringRow, PayShiftRow } from "./rows";
import type { RecurringDraft } from "../recurring/types";
import { makePayrollContext, type PayrollContext, snapshotForDate, snapshotsForJob, toWageSnapshot } from "./snapshots";
import { clampTaxPercentage, resolveHalfTaxMonth } from "./tax";
import type { ShiftComputed, ShiftRow, WageSnapshot } from "./types";
import { withWageAdditionPart } from "./wageAddition";

// The app's pay engine: SharingComputeCore.computeShiftsInRange in
// ios/Shared/SharingComputeCore.swift, with PayrollEngine.computeShiftsForMonth's mapping.

export type ShiftCalculationContext = {
  wageSnapshotId: string | null;
  taxSnapshotId: string | null;
  /** Nominal payday of the shift's pay window. Tax is read on this date. */
  scheduledPayoutDate: string;
  /** The tax rate applied: clamped to 0-100 and halved in the half-tax month. */
  effectiveTaxPercentage: number;
  halfTaxApplied: boolean;
};

export type PricedShiftComputed = ShiftComputed & {
  /** Gross before weekly overtime, set when overtime applied. Conflicts rank on it. */
  preOvertimeGross?: number;
};

/** A shift with its pay. Port of the app's ShiftWithComputations. */
export type PricedShift = {
  /** The stored row, or the occurrence a recurring template projects. */
  shift: PayShiftRow;
  /** The row's job, else the default job. */
  jobId: string | null;
  computed: PricedShiftComputed;
  taxEnabled: boolean;
  /** The payout-date snapshot's saved percentage, before clamping and half tax. */
  taxPercentage: number;
  calculationContext: ShiftCalculationContext | null;
};

export function shiftGrossPay(shift: PricedShift): number {
  return shift.computed.gross;
}

export function shiftEffectiveTaxPercentage(shift: PricedShift): number {
  return shift.calculationContext?.effectiveTaxPercentage ?? shift.taxPercentage;
}

/** Unrounded, as the app keeps it. Round only for display. */
export function shiftNetPay(shift: PricedShift): number {
  const gross = shiftGrossPay(shift);
  return shift.taxEnabled ? gross * (1 - shiftEffectiveTaxPercentage(shift) / 100) : gross;
}

export function shiftTaxAmount(shift: PricedShift): number {
  return shift.taxEnabled ? (shiftGrossPay(shift) * shiftEffectiveTaxPercentage(shift)) / 100 : 0;
}

/**
 * The dates the engine reads to price `startDate`...`endDate`: whole ISO weeks, plus the Sunday
 * before, whose night shift carries hours into Monday. Load stored shifts for this range.
 */
export function payrollReadRange(startDate: string, endDate: string): { startDate: string; endDate: string } {
  if (!isValidISODate(startDate) || !isValidISODate(endDate)) return { startDate, endDate };
  return { startDate: addDays(isoWeekMonday(startDate), -1), endDate: addDays(isoWeekMonday(endDate), 6) };
}

/**
 * Prices every stored and recurring shift from `startDate` to `endDate` (inclusive), in output
 * order. Overtime days, weeks and holidays follow each shift's own date and clock times, so the
 * figures are the same in every time zone. `_timeZone` no longer changes anything.
 */
export function computeShiftsInRange(
  input: PayrollInput,
  startDate: string,
  endDate: string,
  _timeZone?: string,
): PricedShift[] {
  const context = makePayrollContext(
    input.settings,
    input.snapshots.filter((row) => row.deleted_at == null).map(toWageSnapshot),
    input.jobs.filter((job) => job.deleted_at == null),
  );
  const range = payrollReadRange(startDate, endDate);
  const inRange = (date: string) => date >= range.startDate && date <= range.endDate;
  const regular = input.shifts.filter((shift) => shift.deleted_at == null && inRange(shift.shift_date));
  const priced = regular.map((shift) => priceShift(shift, context));

  const seen = new Set(regular.map((shift) => shift.id));
  for (const recurring of input.recurring.filter((row) => row.deleted_at == null)) {
    for (const yearMonth of monthsInRange(range.startDate, range.endDate)) {
      for (const occurrence of generateVirtualShiftsForMonth(yearMonth, {
        start_time: recurring.start_time,
        end_time: recurring.end_time,
        repeat_interval_weeks: recurring.repeat_interval_weeks as RecurringDraft["repeat_interval_weeks"],
        selected_days: recurring.selected_days,
        end_condition: recurring.end_condition ?? null,
        exclusions: recurring.exclusions ?? [],
      })) {
        if (!inRange(occurrence.date)) continue;
        const id = `virtual-${recurring.id}-${occurrence.date}`;
        if (seen.has(id)) continue;
        seen.add(id);
        priced.push(priceShift(virtualShift(recurring, id, occurrence.date, occurrence.weekday), context));
      }
    }
  }

  const ordered = priced.sort(inOutputOrder);
  const excluded = analyzeShiftConflicts(ordered).excludedIds;
  const adjusted = [
    ...applyOvertime(
      ordered.filter((shift) => !excluded.has(shift.shift.id)),
      context,
    ),
    ...ordered.filter((shift) => excluded.has(shift.shift.id)),
  ];
  return adjusted
    .filter((shift) => shift.shift.shift_date >= startDate && shift.shift.shift_date <= endDate)
    .map((shift) => withWageAddition(shift, context))
    .sort(inOutputOrder);
}

export function computeShiftsForMonth(input: PayrollInput, year: number, month: number, _timeZone?: string): PricedShift[] {
  return computeShiftsInRange(input, monthStart(year, month), monthEnd(year, month));
}

function inOutputOrder(a: PricedShift, b: PricedShift): number {
  return (
    compareCodeUnits(a.shift.shift_date, b.shift.shift_date) ||
    compareCodeUnits(a.shift.start_time, b.shift.start_time) ||
    compareCodeUnits(a.shift.id, b.shift.id)
  );
}

/** Conflicts among priced shifts, ranked on pay before overtime. */
export function analyzeShiftConflicts(shifts: PricedShift[]): ConflictAnalysis {
  return conflictAnalysis(
    shifts.map((shift) => ({
      id: shift.shift.id,
      date: shift.shift.shift_date,
      startTime: shift.shift.start_time,
      endTime: shift.shift.end_time,
      gross: shift.computed.preOvertimeGross ?? shift.computed.gross,
    })),
  );
}

/** The shifts that count toward totals, and the analysis that left the others out. */
export function partitionConflicts(shifts: PricedShift[]): { includedShifts: PricedShift[]; analysis: ConflictAnalysis } {
  const analysis = analyzeShiftConflicts(shifts);
  return { includedShifts: shifts.filter((shift) => !analysis.excludedIds.has(shift.shift.id)), analysis };
}

/** SharingRPCRecurringShiftRow.cleanTime: "08:00:00+01" or "08:00:00-05" as "08:00". */
function cleanRecurringTime(time: string): string {
  let cleaned = time;
  const plus = cleaned.indexOf("+");
  if (plus !== -1) cleaned = cleaned.slice(0, plus);
  const minus = cleaned.lastIndexOf("-");
  if (minus > 2) cleaned = cleaned.slice(0, minus);
  return [...cleaned].slice(0, 5).join("");
}

function virtualShift(recurring: PayRecurringRow, id: string, date: string, weekday: number): PayShiftRow {
  return {
    id,
    user_id: recurring.user_id,
    job_id: recurring.job_id ?? null,
    shift_date: date,
    start_time: cleanRecurringTime(recurring.start_time),
    end_time: cleanRecurringTime(recurring.end_time),
    custom_pause_windows: recurring.date_specific_pause_windows?.[date] ?? null,
    custom_supplements: recurring.date_specific_supplements?.[date] ?? null,
    recurring_id: recurring.id,
    recurring_anchor_weekday: weekday,
  };
}

/** The nominal payday of the window holding the date, or the date itself when it has none. */
function scheduledPayoutDate(job: Parameters<typeof payoutScheduleFor>[0], fallbackPayrollDay: number, dateISO: string) {
  if (!isValidISODate(dateISO)) return dateISO;
  return payWindowForDate(payoutScheduleFor(job, fallbackPayrollDay), dateISO)?.payoutDate ?? dateISO;
}

/** The tax on work done on `shiftDate`: the payout date's, halved in the half-tax month. */
export function payoutTax(
  jobId: string | null,
  shiftDate: string,
  context: PayrollContext,
): Pick<PricedShift, "taxEnabled" | "taxPercentage"> & { calculationContext: ShiftCalculationContext } {
  const scoped = snapshotsForJob(jobId, context);
  const job = jobId === null ? undefined : context.jobsById.get(jobId);
  const payoutDate = scheduledPayoutDate(job, context.fallbackPayrollDay, shiftDate);
  const taxSnapshot = snapshotForDate(payoutDate, scoped);

  const taxEnabled = taxSnapshot?.tax_enabled ?? false;
  const halfTaxMonth = resolveHalfTaxMonth(job, context.fallbackHalfTaxMonth);
  const payoutMonth = Number(payoutDate.slice(5, 7));
  const savedTaxPercentage = taxSnapshot?.tax_percentage ?? 0;
  const halfTax = halfTaxMonth !== null && halfTaxMonth === payoutMonth;

  return {
    taxEnabled,
    taxPercentage: savedTaxPercentage,
    calculationContext: {
      wageSnapshotId: snapshotForDate(shiftDate, scoped)?.id ?? null,
      taxSnapshotId: taxSnapshot?.id ?? null,
      scheduledPayoutDate: payoutDate,
      effectiveTaxPercentage: taxEnabled ? clampTaxPercentage(savedTaxPercentage) / (halfTax ? 2 : 1) : 0,
      halfTaxApplied: taxEnabled && halfTax,
    },
  };
}

/** SharingComputeCore.computeShiftWithTax: wage on the shift's date, tax on its payout date. */
function priceShift(shift: PayShiftRow, context: PayrollContext): PricedShift {
  const jobId = shift.job_id ?? context.defaultJobId;
  const wageSnapshot = snapshotForDate(shift.shift_date, snapshotsForJob(jobId, context));
  return {
    shift,
    jobId,
    computed: computeShift(pricingRow(shift), {}, PRESET_SUPPLEMENT_RULES, pricingSnapshot(wageSnapshot), null),
    ...payoutTax(jobId, shift.shift_date, context),
  };
}

/** The row as the calculator reads it, without the legacy per-shift wage the app never prices with. */
function pricingRow(shift: PayShiftRow): ShiftRow {
  return {
    id: shift.id,
    user_id: shift.user_id ?? "",
    job_id: shift.job_id ?? null,
    shift_date: shift.shift_date,
    start_time: shift.start_time,
    end_time: shift.end_time,
    custom_pause_windows: shift.custom_pause_windows ?? null,
    custom_supplements: shift.custom_supplements ?? null,
  };
}

/** A break threshold that is negative or not a number falls back to 5.5 hours. */
function pricingSnapshot(snapshot: WageSnapshot | null): WageSnapshot | null {
  if (snapshot === null) return null;
  const threshold = snapshot.break_threshold_hours;
  return Number.isFinite(threshold) && threshold >= 0 ? snapshot : { ...snapshot, break_threshold_hours: 5.5 };
}

/** Shows the shift's own-wage addition as a supplement, once overtime has read the whole wage. */
function withWageAddition(shift: PricedShift, context: PayrollContext): PricedShift {
  const snapshot = snapshotForDate(shift.shift.shift_date, snapshotsForJob(shift.jobId, context));
  const addition = snapshot?.wage_addition;
  if (addition == null || !(addition > 0)) return shift;
  return { ...shift, computed: { ...shift.computed, ...withWageAdditionPart(shift.computed, addition) } };
}

/** Weekly and daily overtime per job and ISO week, on each shift's own date and clock times. */
function applyOvertime(shifts: PricedShift[], context: PayrollContext): PricedShift[] {
  const byId = new Map(shifts.map((shift) => [shift.shift.id, shift]));
  const adjusted = applyWeeklyOvertime(
    shifts.map((shift) => ({ ...pricingRow(shift.shift), computed: shift.computed })),
    {
      snapshotForShift: (row) => {
        const shift = byId.get(row.id)!;
        return snapshotForDate(shift.shift.shift_date, snapshotsForJob(shift.jobId, context));
      },
      effectiveJobIdForShift: (row) => byId.get(row.id)!.jobId,
      compareShiftIds: compareCodeUnits,
    },
  );
  return shifts.map((shift, index) => {
    const computed = adjusted[index]!.computed;
    return {
      ...shift,
      computed:
        computed.overtimeApplied ? { ...computed, preOvertimeGross: shift.computed.gross } : { ...computed },
    };
  });
}
