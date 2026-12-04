import {
  computeShiftsInRange,
  type PayrollInput,
  type PayRecurringRow,
  type PayShiftRow,
  type PricedShift,
  partitionConflicts,
  shiftGrossPay,
  shiftNetPay,
} from "@payroll";
import { useMemo } from "react";
import { type JobRow, useJobs, useRecurringShifts, useShifts, useWageSnapshots } from "@/data/reads";
import { gridRange, monthGridDays } from "@/features/shifts/dates";
import { browserTimeZone, usePayrollInput, usePricedRange } from "@/features/shifts/pricing";
import type { Slot } from "@/features/shifts/projection";
import { clock, storedEndTime } from "@/features/shifts/time";
import { type TimePair, timePairCounts } from "@/features/shifts/timeInput";
import type { AddDraft } from "./model";

/** The jobs, pay setup and time pairs Add needs, or undefined while any of it loads. */
export function useAddData() {
  const jobs = useJobs();
  const snapshots = useWageSnapshots();
  const shifts = useShifts();
  const patterns = useRecurringShifts();
  return useMemo(() => {
    if (!jobs || !snapshots || !shifts || !patterns) return undefined;
    const active = jobs.filter((job) => job.archived_at == null && job.deleted_at == null);
    // A job takes shifts once its base wage snapshot exists: JobPaySetupStatusService.configuredJobIds.
    const configured = new Set(snapshots.filter((s) => s.deleted_at == null && s.from_date == null).map((s) => s.job_id));
    const live = shifts.filter((s) => s.deleted_at == null);
    const pairs: TimePair[] = timePairCounts(live);
    return { jobs: active as JobRow[], configured, shifts: live, patterns: patterns.filter((p) => p.deleted_at == null), pairs };
  }, [jobs, snapshots, shifts, patterns]);
}

export type AddData = NonNullable<ReturnType<typeof useAddData>>;

const DRAFT_PATTERN = "draft-pattern";
const draftShiftId = (date: string) => `draft:${date}`;
const isDraft = (shift: PricedShift) => shift.shift.id.startsWith("draft:") || shift.shift.id.startsWith(`virtual-${DRAFT_PATTERN}-`);
/** Net pay where the job has tax on, else gross, as iOS shows. */
const primaryPay = (shift: PricedShift) => (shift.taxEnabled ? shiftNetPay(shift) : shiftGrossPay(shift));

export type AddPricing = {
  /** Saved shifts' hours on days of the displayed month. */
  hours: Map<string, { start: string; end: string }>;
  /** What the drafted shifts would pay per day. */
  amounts: Map<string, number>;
  /** The drafted shifts' gross pay per day. */
  gross: Map<string, number>;
  /** Every saved shift and recurring occurrence on the displayed grid, for conflicts. */
  existing: Slot[];
  /** The month's total with the drafts in it, and what they add. Null while loading or when nothing is paid. */
  totals: { primary: number; added: number | null; afterTax: boolean } | null;
};

const monthSum = (shifts: readonly PricedShift[], year: number, month: number) => {
  const prefix = `${year}-${String(month).padStart(2, "0")}-`;
  let sum = 0;
  let afterTax = false;
  for (const shift of shifts) {
    if (!shift.shift.shift_date.startsWith(prefix)) continue;
    sum += primaryPay(shift);
    afterTax ||= shift.taxEnabled;
  }
  return { sum, afterTax };
};

/**
 * The displayed month priced with the draft in it: the engine prices the form's shifts (or its
 * pattern) beside the saved ones, and `partitionConflicts` leaves overlapping ones out of the totals
 * as it does everywhere else. Nothing here does pay math.
 */
export function useAddPricing(draft: AddDraft, jobId: string | null, jobConfigured: boolean, year: number, month: number): AddPricing | undefined {
  const input = usePayrollInput();
  const grid = useMemo(() => gridRange(monthGridDays(year, month)), [year, month]);
  const saved = usePricedRange(grid.start, grid.end);

  return useMemo(() => {
    if (!saved || !input) return undefined;
    const hours = new Map<string, { start: string; end: string }>();
    const existing: Slot[] = [];
    for (const shift of saved.shifts) {
      const slot = { date: shift.shift.shift_date, start: clock(shift.shift.start_time), end: clock(shift.shift.end_time) };
      existing.push(slot);
      if (!hours.has(slot.date)) hours.set(slot.date, { start: slot.start, end: slot.end });
    }

    const amounts = new Map<string, number>();
    const gross = new Map<string, number>();
    const complete = jobId !== null && jobConfigured && draft.start !== null && draft.end !== null;
    let withDraft: PayrollInput | null = null;
    if (complete) {
      const start_time = draft.start!;
      const end_time = storedEndTime(draft.end!, start_time);
      if (draft.mode === "single" && draft.dates.length > 0) {
        const rows: PayShiftRow[] = draft.dates.map((date) => ({ id: draftShiftId(date), job_id: jobId, shift_date: date, start_time, end_time }));
        withDraft = { ...input, shifts: [...input.shifts, ...rows] };
      } else if (draft.mode === "recurring" && Object.keys(draft.days).length > 0) {
        const row: PayRecurringRow = {
          id: DRAFT_PATTERN,
          job_id: jobId,
          start_time,
          end_time,
          repeat_interval_weeks: draft.interval,
          selected_days: draft.days,
          end_condition: draft.endCondition,
          exclusions: [],
        };
        withDraft = { ...input, recurring: [...input.recurring, row] };
      }
    }

    const base = monthSum(saved.included, year, month);
    if (!withDraft) {
      return { hours, amounts, gross, existing, totals: saved.included.length > 0 ? { primary: base.sum, added: null, afterTax: base.afterTax } : null };
    }
    const priced = computeShiftsInRange(withDraft, grid.start, grid.end, browserTimeZone());
    for (const shift of priced) {
      if (!isDraft(shift)) continue;
      amounts.set(shift.shift.shift_date, primaryPay(shift));
      gross.set(shift.shift.shift_date, shiftGrossPay(shift));
    }
    const { includedShifts } = partitionConflicts(priced);
    const total = monthSum(includedShifts, year, month);
    const added = total.sum - base.sum;
    return { hours, amounts, gross, existing, totals: { primary: total.sum, added: added > 0 ? added : null, afterTax: total.afterTax } };
  }, [saved, input, draft, jobId, jobConfigured, year, month, grid]);
}
