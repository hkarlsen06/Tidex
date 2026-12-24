import {
  breakDeductionBreakdown,
  classifiedWagePeriods,
  groupedSupplementSegments,
  payTotals,
  preBreakWagePeriods,
  type PricedShift,
  shiftGrossPay,
  shiftNetPay,
  shiftTaxAmount,
  type SupplementSegment,
  type WagePeriod,
} from "@payroll";

// How the details sheet splits a priced shift's pay into rows: ShiftBreakdown.swift and the
// computed properties of ShiftDetailsSheet.swift. Every amount comes from the engine's wage
// periods and `payTotals`; this file only groups them for display.

export type { SupplementSegment };
export { isWageAddition, supplementSegmentTimeRange } from "@payroll";

const roundCents = (amount: number) => Math.round(amount * 100) / 100;

/** SupplementSegment.grouped: one row per supplement, so overlapping ones never show as their sum. */
export const groupSupplementSegments = (periods: readonly WagePeriod[]) => groupedSupplementSegments([...periods]);

export type BreakDeductionPart =
  | { kind: "base"; hours: number; rate: number | null; amount: number }
  | { kind: "supplement"; segment: SupplementSegment; hours: number; rate: number; amount: number };

/** BreakDeductionBreakdown.make: what the break took, from base pay and each supplement. */
function breakDeductionParts(priced: PricedShift): BreakDeductionPart[] | null {
  const parts = breakDeductionBreakdown(priced)?.parts ?? [];
  const rows = parts.flatMap((part): BreakDeductionPart[] => {
    if (part.kind === "base") return [{ kind: "base", hours: part.hours, rate: part.rate, amount: part.amount }];
    return part.segment && part.rate != null
      ? [{ kind: "supplement", segment: part.segment, hours: part.hours, rate: part.rate, amount: part.amount }]
      : [];
  });
  return rows.length > 0 ? rows : null;
}

export type ShiftBreakdown = {
  headline: { amount: number; net: boolean };
  base: number;
  supplement: { amount: number; segments: SupplementSegment[] };
  overtime: { amount: number; segments: SupplementSegment[] };
  breakDeduction: { amount: number; parts: BreakDeductionPart[] } | null;
  tax: { gross: number; amount: number } | null;
  /** Whether any of base/supplement/overtime/break rows show. */
  hasComponents: boolean;
};

export function shiftBreakdown(priced: PricedShift): ShiftBreakdown {
  const computed = priced.computed;
  const taxAmount = shiftTaxAmount(priced);
  const showsTax = priced.taxEnabled && taxAmount > 0;
  // The overtime premium alone. The supplements kept during overtime show with the others.
  const paidPeriods = classifiedWagePeriods(priced);
  const overtimeSegments = groupSupplementSegments(paidPeriods).filter((segment) => segment.isOvertime);

  // With a break the rows show pay before it, at the rates overtime left the paid minutes with.
  const parts = breakDeductionParts(priced);
  const preBreakPeriods = parts ? preBreakWagePeriods(priced) : null;
  const preBreak = preBreakPeriods ? payTotals(preBreakPeriods) : null;
  const totalSupplement = preBreak ? preBreak.supplementPay : computed.supplementPay;
  const supplementSegments = groupSupplementSegments(preBreakPeriods ?? paidPeriods)
    .filter((segment) => !segment.isOvertime);
  // Overtime premium with no other supplement is the whole supplement pay, already rounded.
  const overtimeAmount = overtimeSegments.length > 0 && supplementSegments.length === 0
    ? totalSupplement
    : roundCents(overtimeSegments.reduce((sum, segment) => sum + segment.hours * segment.rate, 0));
  const supplementAmount = roundCents(Math.max(0, totalSupplement - overtimeAmount));
  const hasSupplement = supplementAmount > 0 && supplementSegments.length > 0;
  const hasOvertime = overtimeAmount > 0 && overtimeSegments.length > 0;

  return {
    headline: { amount: showsTax ? shiftNetPay(priced) : shiftGrossPay(priced), net: showsTax },
    base: preBreak ? preBreak.basePay : computed.basePay,
    supplement: { amount: hasSupplement ? supplementAmount : 0, segments: hasSupplement ? supplementSegments : [] },
    overtime: { amount: hasOvertime ? overtimeAmount : 0, segments: hasOvertime ? overtimeSegments : [] },
    breakDeduction: parts ? { amount: parts.reduce((sum, part) => sum + part.amount, 0), parts } : null,
    tax: showsTax ? { gross: shiftGrossPay(priced), amount: taxAmount } : null,
    hasComponents: hasSupplement || hasOvertime || parts !== null,
  };
}

/**
 * The rows of the shared image (ShareableShiftCard.swift). The image has no break row, so its base
 * and supplement rows are what was paid after the break, and add up to the gross under them.
 */
export function shareCardBreakdown(priced: PricedShift): { base: number; supplementTotal: number; segments: SupplementSegment[] } | null {
  const segments = groupSupplementSegments(classifiedWagePeriods(priced));
  const { basePay, supplementPay } = priced.computed;
  return supplementPay > 0 && segments.length > 0 ? { base: basePay, supplementTotal: supplementPay, segments } : null;
}
