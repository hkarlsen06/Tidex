import { computeShiftsInRange, shiftGrossPay } from "@payroll";
import { useMemo } from "react";
import { type JobRow } from "@/data/reads";
import { addDays } from "@/features/shifts/dates";
import { browserTimeZone, usePayrollInput } from "@/features/shifts/pricing";
import { conflictingDates, existingSlots } from "@/features/shifts/projection";
import { shiftLengthMinutes, storedEndTime } from "@/features/shifts/time";
import type { MessageKey } from "@/i18n";
import type { AddDraft } from "./model";
import type { AddData } from "./useAddData";

// AddShiftViewModel.paymentSuggestionReason: a single optional offer to record the shift as a
// wage adjustment, for a day that looks like a payment rather than worked hours.

const PAYMENT_WORDS = new Set(["nav", "benefit", "benefits", "bonus", "bonuses", "trygd", "trygdeytelse", "dagpenger", "utbetaling"]);
const LONG_SHIFT_MINUTES = 16 * 60;
const MIN_COMPARABLE_SHIFTS = 5;
const UNUSUAL_EARNINGS_MULTIPLIER = 4;

export function hasPaymentLikeName(name: string): boolean {
  const words = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u);
  return words.some((word) => PAYMENT_WORDS.has(word));
}

export type PaymentSuggestion = { reason: MessageKey; gross: number | null };

/** Whether `gross` is at least four times the median of five or more comparable shifts. */
export function isUnusuallyLarge(gross: number, comparable: readonly number[]): boolean {
  if (comparable.length < MIN_COMPARABLE_SHIFTS) return false;
  const sorted = [...comparable].sort((a, b) => a - b);
  return gross >= sorted[Math.floor(sorted.length / 2)]! * UNUSUAL_EARNINGS_MULTIPLIER;
}

/** The suggestion for the single chosen day, or null. Its gross is what the shift would pay. */
export function usePaymentSuggestion(draft: AddDraft, job: JobRow | null, data: AddData | undefined): PaymentSuggestion | null {
  const input = usePayrollInput();
  const date = draft.mode === "single" && draft.dates.length === 1 ? draft.dates[0]! : null;
  const { start, end } = draft;
  // Priced here, not taken from the calendar's month, which may not be the chosen day's.
  const gross = useMemo(() => {
    if (!input || !date || !start || !end || !job || !data?.configured.has(job.id)) return null;
    const row = { id: `draft:${date}`, job_id: job.id, shift_date: date, start_time: start, end_time: storedEndTime(end, start) };
    const priced = computeShiftsInRange({ ...input, shifts: [...input.shifts, row] }, date, date, browserTimeZone());
    const own = priced.find((shift) => shift.shift.id === row.id);
    return own ? shiftGrossPay(own) : null;
  }, [input, date, start, end, job, data]);

  return useMemo(() => {
    if (!date || !start || !end || !job || !data) return null;
    if (hasPaymentLikeName(job.name)) return { reason: "addShift.payment.nameReason", gross };
    const stored = storedEndTime(end, start);
    const slots = existingSlots(data.shifts, data.patterns, addDays(date, -1), addDays(date, 1));
    if (conflictingDates([date], start, stored, slots).size > 0) return { reason: "addShift.payment.overlapReason", gross };
    if (shiftLengthMinutes(start, stored) >= LONG_SHIFT_MINUTES) return { reason: "addShift.payment.longReason", gross };
    if (gross === null || !input) return null;
    const own = data.shifts.filter((shift) => shift.job_id === job.id).map((shift) => shift.shift_date).sort();
    if (own.length < MIN_COMPARABLE_SHIFTS) return null;
    const comparable = computeShiftsInRange(input, own[0]!, own[own.length - 1]!, browserTimeZone())
      .filter((shift) => shift.jobId === job.id && !shift.shift.id.startsWith("virtual-") && !shift.shift.id.startsWith("draft:"))
      .map(shiftGrossPay)
      .filter((amount) => Number.isFinite(amount) && amount > 0);
    return isUnusuallyLarge(gross, comparable) ? { reason: "addShift.payment.largeReason", gross } : null;
  }, [date, start, end, job, data, gross, input]);
}
