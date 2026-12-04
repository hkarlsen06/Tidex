import { breakDeductionBreakdown, computeShift, payTotals, PRESET_SUPPLEMENT_RULES, type ShiftRow, snapshotForDate, type WageSnapshot } from "@payroll";
import type { CarriedShift } from "./storage";

/**
 * What the carried demo shift pays with the wage just saved (CarriedShiftPay). The parts add up
 * the way the shift details sheet shows them: base and supplements before the break, then the
 * break deduction, then gross.
 */
export type CarriedShiftPay = {
  shift: CarriedShift;
  currency: string;
  /** Hours before the break, the hours the base pay is for. */
  workedHours: number;
  basePay: number;
  supplementPay: number;
  breakDeduction: number;
  gross: number;
  /** Each date's gross pay, drawn in its calendar cell. */
  dailyGross: Map<string, number>;
};

export function carriedShiftPay(shift: CarriedShift, snapshots: WageSnapshot[], currency: string): CarriedShiftPay {
  let workedHours = 0;
  let basePay = 0;
  let supplementPay = 0;
  let breakDeduction = 0;
  let gross = 0;
  const dailyGross = new Map<string, number>();

  for (const date of shift.dates) {
    const row: ShiftRow = { id: `carried-${date}`, user_id: "", shift_date: date, start_time: shift.startTime, end_time: shift.endTime };
    const computed = computeShift(row, {}, PRESET_SUPPLEMENT_RULES, snapshotForDate(date, snapshots));
    workedHours += computed.durationHours;
    gross += computed.gross;
    dailyGross.set(date, computed.gross);
    const deduction = computed.breakAudit.deductedHours > 0 ? breakDeductionBreakdown(computed.originalWagePeriods, computed.wagePeriods) : null;
    if (deduction) {
      const before = payTotals(computed.originalWagePeriods);
      basePay += before.basePay;
      supplementPay += before.supplementPay;
      breakDeduction += deduction.totalAmount;
    } else {
      basePay += computed.basePay;
      supplementPay += computed.supplementPay;
    }
  }
  return { shift, currency, workedHours, basePay, supplementPay, breakDeduction, gross, dailyGross };
}
